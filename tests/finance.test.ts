import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyFullSchema,
  clearDatabase,
  removeDatabase,
  runDomainWorker,
  type WorkerResponse,
} from "./domain-test-helper";

const fixture = vi.hoisted(() => ({
  filename: process.cwd() + "\\domain-finance-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
}));

vi.mock("../lib/server/db", async () => {
  const { PrismaClient } = await import("../generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  return {
    prisma: new PrismaClient({
      adapter: new PrismaBetterSqlite3({ url: fixture.filename, timeout: 5_000 }),
    }),
  };
});

import { prisma } from "../lib/server/db";
import { createManualCash, deleteManualCash } from "../lib/server/cash";
import { type Actor } from "../lib/server/operations";
import { deletePayment, editDebt, savePayment } from "../lib/server/receivables";
import { createReturn, deleteReturn } from "../lib/server/returns";
import { createManualDebt, createSale } from "../lib/server/sales";

const cashier: Actor = { id: 2, role: "admin", branchId: null }; // only admin records sales, top-ups, cash, returns and receivables
const foreignCashier: Actor = { id: 4, role: "teknisi", branchId: 2 };

async function seed(): Promise<void> {
  await prisma.cabang.createMany({
    data: [
      { id: 1, nama: "Cabang Satu", namaNormalized: "cabang-satu", aktif: true },
      { id: 2, nama: "Cabang Dua", namaNormalized: "cabang-dua", aktif: true },
    ],
  });
  await prisma.user.createMany({
    data: [
      { id: 1, username: "admin", password: "test", namaLengkap: "Admin", role: "admin", aktif: true },
      { id: 2, username: "cashier", password: "test", namaLengkap: "Owner", role: "admin", cabangId: null, aktif: true },
      { id: 4, username: "foreign-cashier", password: "test", namaLengkap: "Teknisi Dua", role: "teknisi", cabangId: 2, aktif: true },
    ],
  });
  await prisma.sparepart.createMany({
    data: [
      {
        id: 1,
        kode: "SP-1",
        kodeNormalized: "sp-1",
        nama: "Part Satu",
        hargaBeli: 10_000_000n,
        hargaJual: 15_000_000n,
        stok: 4,
        cabangId: 1,
      },
      {
        id: 2,
        kode: "SP-2",
        kodeNormalized: "sp-2",
        nama: "Part Dua",
        hargaBeli: 10_000n,
        hargaJual: 2_000_000n,
        stok: 2,
        cabangId: 2,
      },
    ],
  });
}

function manualDebt(operationKey: string, overrides: Record<string, unknown> = {}) {
  return {
    branchId: 1,
    customer: "Piutang Manual",
    total: "300000.00",
    initialPayment: "50000.00",
    operationKey,
    ...overrides,
  };
}

function workerOk(response: WorkerResponse): response is Extract<WorkerResponse, { ok: true }> {
  return response.ok;
}

beforeAll(async () => {
  applyFullSchema(fixture.filename);
  await prisma.$connect();
});

beforeEach(async () => {
  clearDatabase(fixture.filename);
  await seed();
});

afterAll(async () => {
  await prisma.$disconnect();
  removeDatabase(fixture.filename);
});

describe("finance mutations on a full file-backed SQLite schema", () => {
  it("keeps equal installments distinct, edits and deletes the exact cash link, and reconciles a zero initial payment", async () => {
    const debt = await createManualDebt(cashier, manualDebt("debt-create"));
    const firstPayment = await savePayment(cashier, {
      saleId: debt.id,
      amount: "100000.00",
      operationKey: "payment-one",
    });
    const secondPayment = await savePayment(cashier, {
      saleId: debt.id,
      amount: "100000.00",
      operationKey: "payment-two",
    });
    expect(firstPayment.id).not.toBe(secondPayment.id);

    let sale = await prisma.penjualan.findUnique({ where: { id: debt.id } });
    expect(sale).toMatchObject({
      total: 30_000_000n,
      initialPayment: 5_000_000n,
      dibayar: 25_000_000n,
      sisa: 5_000_000n,
      statusPembayaran: "kasbon",
    });
    const linked = await prisma.kasMasuk.findMany({
      where: { paymentId: { not: null } },
      select: { paymentId: true, nominal: true, origin: true },
      orderBy: { id: "asc" },
    });
    expect(linked).toEqual([
      { paymentId: firstPayment.id, nominal: 10_000_000n, origin: "payment" },
      { paymentId: secondPayment.id, nominal: 10_000_000n, origin: "payment" },
    ]);

    await savePayment(cashier, {
      id: firstPayment.id,
      saleId: debt.id,
      amount: "120000.00",
      operationKey: "payment-one-edit",
    });
    expect(await prisma.kasMasuk.findUnique({ where: { paymentId: firstPayment.id }, select: { nominal: true } }))
      .toEqual({ nominal: 12_000_000n });
    expect(await prisma.kasMasuk.findUnique({ where: { paymentId: secondPayment.id }, select: { nominal: true } }))
      .toEqual({ nominal: 10_000_000n });

    await deletePayment(cashier, { id: secondPayment.id, operationKey: "payment-two-delete" });
    sale = await prisma.penjualan.findUnique({ where: { id: debt.id } });
    expect(sale).toMatchObject({ dibayar: 17_000_000n, sisa: 13_000_000n });
    expect(await prisma.kasMasuk.findUnique({ where: { paymentId: secondPayment.id } })).toBeNull();
    await expect(savePayment(cashier, {
      saleId: debt.id,
      amount: "200000.00",
      operationKey: "payment-over",
    })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    await expect(editDebt(cashier, {
      id: debt.id,
      customer: "Piutang Diperbarui",
      total: "300000.00",
      initialPayment: "0.00",
      operationKey: "debt-zero-initial",
    })).resolves.toEqual({ id: debt.id });
    sale = await prisma.penjualan.findUnique({ where: { id: debt.id } });
    expect(sale).toMatchObject({
      pelanggan: "Piutang Diperbarui",
      initialPayment: 0n,
      dibayar: 12_000_000n,
      sisa: 18_000_000n,
    });
    expect(await prisma.kasMasuk.findUnique({ where: { saleId: debt.id } })).toBeNull();
  });

  it("blocks changing a zero initial payment when matching unresolved legacy cash exists", async () => {
    const debt = await createManualDebt(cashier, manualDebt("legacy-zero-create", { initialPayment: "0.00" }));
    await prisma.kasMasuk.create({
      data: { sumber: "piutang", referensiId: debt.id, nominal: 1_000_000n, cabangId: 1, userId: cashier.id, origin: "legacy_unresolved" },
    });

    await expect(editDebt(cashier, {
      id: debt.id,
      customer: "Piutang Manual",
      total: "300000.00",
      initialPayment: "10000.00",
      operationKey: "legacy-zero-edit",
    })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.penjualan.findUnique({ where: { id: debt.id }, select: { initialPayment: true } }))
      .toEqual({ initialPayment: 0n });
  });

  it("blocks clearing an initial payment when matching unresolved legacy cash exists", async () => {
    const debt = await createManualDebt(cashier, manualDebt("legacy-paid-create"));
    await prisma.kasMasuk.create({
      data: { sumber: "penjualan", referensiId: debt.id, nominal: 5_000_000n, cabangId: 1, userId: cashier.id, origin: "legacy_unresolved" },
    });

    await expect(editDebt(cashier, {
      id: debt.id,
      customer: "Piutang Manual",
      total: "300000.00",
      initialPayment: "0.00",
      operationKey: "legacy-paid-edit",
    })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.penjualan.findUnique({ where: { id: debt.id }, select: { initialPayment: true } }))
      .toEqual({ initialPayment: 5_000_000n });
  });

  it("allows exactly one independent process to settle the last debt balance", async () => {
    const debt = await createManualDebt(cashier, manualDebt("debt-race-create", {
      customer: "Race Debt",
      total: "100000.00",
      initialPayment: "0.00",
    }));
    const input = (operationKey: string) => ({
      saleId: debt.id,
      amount: "100000.00",
      operationKey,
    });
    const [left, right] = await Promise.all([
      runDomainWorker(fixture.filename, { command: "payment", actor: cashier, input: input("race-payment-left") }),
      runDomainWorker(fixture.filename, { command: "payment", actor: cashier, input: input("race-payment-right") }),
    ]);

    expect([left, right].filter(workerOk)).toHaveLength(1);
    expect([left, right].filter((response) => !response.ok)).toHaveLength(1);
    expect(await prisma.penjualan.findUnique({ where: { id: debt.id }, select: { dibayar: true, sisa: true } }))
      .toEqual({ dibayar: 10_000_000n, sisa: 0n });
    expect(await prisma.pembayaranPiutang.count({ where: { penjualanId: debt.id } })).toBe(1);
    expect(await prisma.kasMasuk.count({ where: { paymentId: { not: null } } })).toBe(1);
  });

  it("returns customer stock with an exact refund link, rejects over/cross-branch returns, and rolls back failed cancellation", async () => {
    const sale = await createSale(cashier, {
      branchId: 1,
      customer: "Pembeli Return",
      items: [{ sparepartId: 1, quantity: 2 }],
      discount: "0.00",
      paymentMode: "lunas",
      paid: "300000.00",
      operationKey: "sale-for-return",
    });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 2 });

    const customerReturn = await createReturn(cashier, {
      branchId: 1,
      type: "pelanggan",
      referenceType: "penjualan",
      referenceId: sale.id,
      sparepartId: 1,
      quantity: 1,
      amount: "150000.00",
      note: "Barang dikembalikan",
      operationKey: "customer-return",
    });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 3 });
    expect(await prisma.kasKeluar.findUnique({ where: { returnId: customerReturn.id }, select: { nominal: true, origin: true } }))
      .toEqual({ nominal: 15_000_000n, origin: "return" });
    await expect(deleteManualCash(cashier, {
      direction: "out",
      id: (await prisma.kasKeluar.findUnique({ where: { returnId: customerReturn.id }, select: { id: true } }))!.id,
      operationKey: "cannot-delete-refund",
    })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    await expect(createReturn(cashier, {
      branchId: 1,
      type: "pelanggan",
      referenceType: "penjualan",
      referenceId: sale.id,
      sparepartId: 1,
      quantity: 2,
      amount: "300000.00",
      operationKey: "return-over-quantity",
    })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    await expect(createReturn(cashier, {
      branchId: 2,
      type: "pelanggan",
      referenceType: "penjualan",
      referenceId: sale.id,
      sparepartId: 1,
      quantity: 1,
      amount: "150000.00",
      operationKey: "return-cross-branch",
    })).rejects.toMatchObject({ status: 404 });
    expect(await prisma.retur.count()).toBe(1);

    const supplierReturn = await createReturn(cashier, {
      branchId: 1,
      type: "supplier",
      referenceType: "penjualan",
      referenceId: sale.id,
      sparepartId: 1,
      quantity: 1,
      amount: "0.00",
      operationKey: "supplier-return",
    });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 2 });
    expect(await prisma.kasKeluar.count()).toBe(1);
    await deleteReturn(cashier, { id: supplierReturn.id, operationKey: "supplier-return-delete" });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 3 });

    const failedCancellation = await createReturn(cashier, {
      branchId: 1,
      type: "pelanggan",
      referenceType: "penjualan",
      referenceId: sale.id,
      sparepartId: 1,
      quantity: 1,
      amount: "150000.00",
      operationKey: "return-cancel-fails",
    });
    await prisma.sparepart.update({ where: { id: 1 }, data: { stok: 0 } });
    await expect(deleteReturn(cashier, { id: failedCancellation.id, operationKey: "return-cancel-fails-delete" }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.retur.findUnique({ where: { id: failedCancellation.id } })).not.toBeNull();
    expect(await prisma.kasKeluar.findUnique({ where: { returnId: failedCancellation.id } })).not.toBeNull();
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 0 });
  });

  it("allows manual cash removal while preserving automatic sale cash", async () => {
    const sale = await createSale(cashier, {
      branchId: 1,
      customer: "Kas Otomatis",
      items: [{ sparepartId: 1, quantity: 1 }],
      discount: "0.00",
      paymentMode: "lunas",
      paid: "150000.00",
      operationKey: "cash-sale",
    });
    const automatic = await prisma.kasMasuk.findUnique({ where: { saleId: sale.id }, select: { id: true } });
    await expect(deleteManualCash(cashier, {
      direction: "in",
      id: automatic!.id,
      operationKey: "cannot-delete-sale-cash",
    })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.kasMasuk.findUnique({ where: { id: automatic!.id } })).not.toBeNull();

    const manual = await createManualCash(cashier, {
      direction: "in",
      branchId: 1,
      amount: "123.45",
      description: "Kas manual",
      operationKey: "manual-cash-create",
    });
    await expect(deleteManualCash(cashier, {
      direction: "in",
      id: manual.id,
      operationKey: "manual-cash-delete",
    })).resolves.toEqual({ id: manual.id });
    expect(await prisma.kasMasuk.findUnique({ where: { id: manual.id } })).toBeNull();

    await expect(createReturn(foreignCashier, {
      branchId: 1,
      type: "supplier",
      sparepartId: 1,
      quantity: 1,
      amount: "0.00",
      operationKey: "foreign-return",
    })).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });
});
