import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyFullSchema,
  clearDatabase,
  removeDatabase,
  runDomainWorker,
  type WorkerResponse,
} from "./domain-test-helper";

const fixture = vi.hoisted(() => ({
  filename: process.cwd() + "\\domain-sales-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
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
import { type Actor } from "../lib/server/operations";
import { listSales } from "../lib/server/queries/operations";
import { createSale, deleteSale } from "../lib/server/sales";

const admin: Actor = { id: 1, role: "admin", branchId: null };
const cashier: Actor = { id: 2, role: "admin", branchId: null }; // only admin records sales, top-ups, cash, returns and receivables

async function seed(): Promise<void> {
  await prisma.cabang.create({
    data: { id: 1, nama: "Cabang Satu", namaNormalized: "cabang-satu", aktif: true },
  });
  await prisma.user.create({
    data: { id: 1, username: "admin", password: "test", namaLengkap: "Admin", role: "admin", aktif: true },
  });
  await prisma.user.create({
    data: { id: 2, username: "cashier", password: "test", namaLengkap: "Owner", role: "admin", cabangId: null, aktif: true },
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
        hargaBeli: 1_000_000n,
        hargaJual: 2_000_000n,
        stok: 0,
        cabangId: 1,
      },
    ],
  });
}

function saleInput(operationKey: string, overrides: Record<string, unknown> = {}) {
  return {
    branchId: 1,
    customer: "Pelanggan F05",
    items: [
      { sparepartId: 1, quantity: 1 },
      { sparepartId: 1, quantity: 1 },
    ],
    discount: "10000.00",
    paymentMode: "kasbon" as const,
    paid: "50000.00",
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

describe("sales mutations on a full file-backed SQLite schema", () => {
  it("matches F05, aggregates duplicate lines, replays durably, and keeps receipt sequence after deletion", async () => {
    const input = saleInput("sale-f05");
    const first = await createSale(cashier, input);
    const replay = await createSale(cashier, input);

    expect(replay).toEqual(first);
    expect(first).toMatchObject({ id: 1 });
    expect(first.receipt).toMatch(/^PJ-\d{8}-0001$/);

    const sale = await prisma.penjualan.findUnique({
      where: { id: first.id },
      include: { items: true },
    });
    expect(sale).toMatchObject({
      total: 29_000_000n,
      diskon: 1_000_000n,
      laba: 9_000_000n,
      dibayar: 5_000_000n,
      initialPayment: 5_000_000n,
      sisa: 24_000_000n,
      statusPembayaran: "kasbon",
      status: "selesai",
    });
    expect(sale?.items).toHaveLength(1);
    expect(sale?.items[0]).toMatchObject({
      sparepartId: 1,
      jumlah: 2,
      hargaBeli: 10_000_000n,
      hargaJual: 15_000_000n,
      subtotal: 30_000_000n,
      laba: 10_000_000n,
    });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 2 });
    expect(await prisma.kasMasuk.findMany({ select: { nominal: true, origin: true, saleId: true } })).toEqual([
      { nominal: 5_000_000n, origin: "sale", saleId: first.id },
    ]);
    const request = await prisma.mutationRequest.findUnique({
      where: { actorId_key: { actorId: cashier.id, key: "sale-f05" } },
    });
    expect(request).toMatchObject({ kind: "sale.create", resultId: first.id });
    expect(request?.resultJson).toBe(JSON.stringify(first));

    await expect(createSale(cashier, { ...input, paid: "60000.00" })).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
    });

    await expect(deleteSale(cashier, { id: first.id, operationKey: "sale-delete-f05" })).resolves.toEqual({ id: first.id });
    expect(await prisma.penjualan.count()).toBe(0);
    expect(await prisma.kasMasuk.count()).toBe(0);
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 4 });

    // The durable result remains available even after its source rows are removed.
    await expect(createSale(cashier, input)).resolves.toEqual(first);

    const second = await createSale(cashier, saleInput("sale-after-delete"));
    expect(second.receipt).toMatch(/^PJ-\d{8}-0002$/);
    expect(await prisma.notaSequence.findFirst({ where: { branchId: 1, prefix: "PJ" } })).toMatchObject({ value: 2 });
  });

  it("rejects invalid quantity and rolls back every effect when the second item has no stock", async () => {
    await expect(createSale(cashier, saleInput("negative", {
      items: [{ sparepartId: 1, quantity: 0 }],
    }))).rejects.toMatchObject({ code: "VALIDATION", status: 422 });
    expect(await prisma.penjualan.count()).toBe(0);
    expect(await prisma.mutationRequest.count()).toBe(0);

    await expect(createSale(cashier, saleInput("second-item-fails", {
      items: [
        { sparepartId: 1, quantity: 1 },
        { sparepartId: 2, quantity: 1 },
      ],
      discount: "0.00",
      paymentMode: "lunas",
      paid: "170000.00",
    }))).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    expect(await prisma.penjualan.count()).toBe(0);
    expect(await prisma.penjualanItem.count()).toBe(0);
    expect(await prisma.kasMasuk.count()).toBe(0);
    expect(await prisma.mutationRequest.count()).toBe(0);
    expect(await prisma.notaSequence.count()).toBe(0);
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 4 });
    expect(await prisma.sparepart.findUnique({ where: { id: 2 }, select: { stok: true } })).toEqual({ stok: 0 });
  });

  it("allows exactly one independent process to sell the last unit", async () => {
    await prisma.sparepart.update({ where: { id: 1 }, data: { stok: 1 } });
    const input = (operationKey: string) => ({
      branchId: 1,
      customer: "Race",
      items: [{ sparepartId: 1, quantity: 1 }],
      discount: "0.00",
      paymentMode: "lunas" as const,
      paid: "150000.00",
      operationKey,
    });

    const [left, right] = await Promise.all([
      runDomainWorker(fixture.filename, { command: "sale", actor: cashier, input: input("race-sale-left") }),
      runDomainWorker(fixture.filename, { command: "sale", actor: cashier, input: input("race-sale-right") }),
    ]);
    expect([left, right].filter(workerOk)).toHaveLength(1);
    expect([left, right].filter((response) => !response.ok)).toHaveLength(1);
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 0 });
    expect(await prisma.penjualan.count()).toBe(1);
    expect(await prisma.kasMasuk.count({ where: { origin: "sale" } })).toBe(1);
    expect(await prisma.penjualan.findMany({ select: { noNota: true } })).toHaveLength(1);
  });

  it("rejects out-of-scope creation and preserves the database", async () => {
    await expect(createSale(admin, saleInput("admin-without-branch", { branchId: undefined }))).rejects.toMatchObject({
      code: "VALIDATION",
      status: 422,
    });
    expect(await prisma.penjualan.count()).toBe(0);
    expect(await prisma.mutationRequest.count()).toBe(0);
  });

  it("filters operation dates by APP_TIMEZONE calendar boundaries", async () => {
    const previousTimeZone = process.env.APP_TIMEZONE;
    process.env.APP_TIMEZONE = "Asia/Makassar";
    try {
      await prisma.penjualan.createMany({
        data: [
          { noNota: "PJ-BEFORE", tanggal: new Date("2026-09-09T15:59:59.999Z"), cabangId: 1, userId: 2 },
          { noNota: "PJ-START", tanggal: new Date("2026-09-09T16:00:00.000Z"), cabangId: 1, userId: 2 },
          { noNota: "PJ-END", tanggal: new Date("2026-09-10T15:59:59.999Z"), cabangId: 1, userId: 2 },
          { noNota: "PJ-AFTER", tanggal: new Date("2026-09-10T16:00:00.000Z"), cabangId: 1, userId: 2 },
        ],
      });

      const result = await listSales(cashier, { from: "2026-09-10", to: "2026-09-10" });
      expect(result.items.map((item) => item.receipt)).toEqual(["PJ-END", "PJ-START"]);
    } finally {
      if (previousTimeZone === undefined) delete process.env.APP_TIMEZONE;
      else process.env.APP_TIMEZONE = previousTimeZone;
    }
  });
});
