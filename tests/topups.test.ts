import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyFullSchema,
  clearDatabase,
  removeDatabase,
  runDomainWorker,
  type WorkerResponse,
} from "./domain-test-helper";

const fixture = vi.hoisted(() => ({
  filename: process.cwd() + "\\domain-topups-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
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
import { deleteManualCash } from "../lib/server/cash";
import {
  correctWallet,
  createTopUp,
  deleteTopUp,
  editTopUp,
  refillWallet,
} from "../lib/server/topups";

const admin: Actor = { id: 1, role: "admin", branchId: null };
const cashier: Actor = { id: 2, role: "admin", branchId: null }; // only admin records sales, top-ups, cash, returns and receivables

async function seed(): Promise<void> {
  await prisma.cabang.create({
    data: { id: 1, nama: "Cabang Satu", namaNormalized: "cabang-satu", aktif: true },
  });
  await prisma.user.createMany({
    data: [
      { id: 1, username: "admin", password: "test", namaLengkap: "Admin", role: "admin", aktif: true },
      { id: 2, username: "cashier", password: "test", namaLengkap: "Owner", role: "admin", cabangId: null, aktif: true },
    ],
  });
  await prisma.wallet.create({
    data: {
      id: 1,
      nama: "Wallet Data",
      namaNormalized: "wallet-data",
      stokSaldo: 20_000_000n,
      biayaAdminDefault: 400_000n,
      cabangId: 1,
    },
  });
}

function topUpInput(operationKey: string, overrides: Record<string, unknown> = {}) {
  return {
    branchId: 1,
    walletId: 1,
    customer: "Pelanggan F07",
    nominal: "100000.00",
    cost: "98000.00",
    sellingPrice: "102000.00",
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

describe("top-up and wallet mutations on a full file-backed SQLite schema", () => {
  it("matches F07, stores cost as selling price minus signed margin, and replays/deletes atomically", async () => {
    const input = topUpInput("topup-f07");
    const first = await createTopUp(cashier, input);
    await expect(createTopUp(cashier, input)).resolves.toEqual(first);

    expect(first).toMatchObject({ id: 1 });
    expect(first.receipt).toMatch(/^TU-\d{8}-0001$/);
    const topUp = await prisma.topUp.findUnique({ where: { id: first.id } });
    expect(topUp).toMatchObject({
      nominal: 10_000_000n,
      biayaAdmin: 400_000n,
      totalBayar: 10_200_000n,
      walletId: 1,
      cabangId: 1,
    });
    expect(topUp ? topUp.totalBayar - topUp.biayaAdmin : null).toBe(9_800_000n);
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 10_200_000n });
    expect(await prisma.kasMasuk.findMany({ select: { nominal: true, origin: true, topUpId: true } })).toEqual([
      { nominal: 10_200_000n, origin: "topup", topUpId: first.id },
    ]);

    await expect(createTopUp(cashier, { ...input, sellingPrice: "101000.00" }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    await expect(deleteTopUp(cashier, { id: first.id, operationKey: "topup-delete-f07" })).resolves.toEqual({ id: first.id });
    expect(await prisma.topUp.count()).toBe(0);
    expect(await prisma.kasMasuk.count()).toBe(0);
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 20_000_000n });
    expect(await prisma.notaSequence.findFirst({ where: { branchId: 1, prefix: "TU" } })).toMatchObject({ value: 1 });
  });

  it("permits a signed top-up margin while keeping wallet and cash effects reversible", async () => {
    const result = await createTopUp(cashier, topUpInput("topup-negative-margin", {
      nominal: "100000.00",
      cost: "102000.00",
      sellingPrice: "100000.00",
    }));
    const row = await prisma.topUp.findUnique({ where: { id: result.id } });
    expect(row).toMatchObject({ biayaAdmin: -200_000n, totalBayar: 10_000_000n, nominal: 10_000_000n });
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 9_800_000n });
    await deleteTopUp(cashier, { id: result.id, operationKey: "delete-negative-margin" });
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 20_000_000n });
  });

  it("binds a durable edit key to the top-up id", async () => {
    const first = await createTopUp(cashier, topUpInput("topup-target-first"));
    const second = await createTopUp(cashier, topUpInput("topup-target-second"));
    const edit = { ...topUpInput("topup-shared-edit", { customer: "Target Pertama" }), id: first.id };

    await expect(editTopUp(cashier, edit)).resolves.toMatchObject({ id: first.id });
    await expect(editTopUp(cashier, { ...edit, id: second.id }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.topUp.findUnique({ where: { id: second.id }, select: { pelanggan: true } }))
      .toEqual({ pelanggan: "Pelanggan F07" });
  });

  it("allocates a new branch receipt when admin moves a top-up", async () => {
    await prisma.cabang.create({ data: { id: 2, nama: "Cabang Dua", namaNormalized: "cabang-dua", aktif: true } });
    await prisma.wallet.create({
      data: { id: 2, nama: "Wallet Dua", namaNormalized: "wallet-dua", stokSaldo: 30_000_000n, biayaAdminDefault: 400_000n, cabangId: 2 },
    });
    const existing = await createTopUp(admin, topUpInput("topup-existing-branch-two", { branchId: 2, walletId: 2 }));
    const first = await createTopUp(cashier, topUpInput("topup-before-move"));

    const moved = await editTopUp(admin, { ...topUpInput("topup-move", { branchId: 2, walletId: 2 }), id: first.id });
    const created = await createTopUp(admin, topUpInput("topup-after-move", { branchId: 2, walletId: 2 }));

    expect(existing.receipt).toMatch(/^TU-\d{8}-0001$/);
    expect(moved.receipt).toMatch(/^TU-\d{8}-0002$/);
    expect(created.receipt).toMatch(/^TU-\d{8}-0003$/);
    expect(await prisma.topUp.findUnique({ where: { id: first.id }, select: { cabangId: true, noNota: true } }))
      .toEqual({ cabangId: 2, noNota: moved.receipt });
  });

  it("allows exactly one independent process to consume the last wallet balance", async () => {
    await prisma.wallet.update({ where: { id: 1 }, data: { stokSaldo: 9_800_000n } });
    const input = (operationKey: string) => topUpInput(operationKey, {
      customer: "Race Wallet",
      nominal: "100000.00",
      cost: "98000.00",
      sellingPrice: "102000.00",
    });
    const [left, right] = await Promise.all([
      runDomainWorker(fixture.filename, { command: "topup", actor: cashier, input: input("race-topup-left") }),
      runDomainWorker(fixture.filename, { command: "topup", actor: cashier, input: input("race-topup-right") }),
    ]);

    expect([left, right].filter(workerOk)).toHaveLength(1);
    expect([left, right].filter((response) => !response.ok)).toHaveLength(1);
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 0n });
    expect(await prisma.topUp.count()).toBe(1);
    expect(await prisma.kasMasuk.count({ where: { origin: "topup" } })).toBe(1);
  });

  it("records refill and correction cash with wallet identity and protects it from generic deletion", async () => {
    const refill = await refillWallet(cashier, { walletId: 1, amount: "100000.00", operationKey: "wallet-refill" });
    await expect(refillWallet(cashier, { walletId: 1, amount: "100000.00", operationKey: "wallet-refill" }))
      .resolves.toEqual(refill);
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 30_000_000n });
    expect(await prisma.kasKeluar.findUnique({ where: { id: refill.id }, select: { nominal: true, origin: true, walletId: true } }))
      .toEqual({ nominal: 10_000_000n, origin: "wallet_refill", walletId: 1 });
    await expect(deleteManualCash(cashier, { direction: "out", id: refill.id, operationKey: "delete-refill-cash" }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 30_000_000n });

    const correction = await correctWallet(admin, {
      walletId: 1,
      direction: "decrease",
      amount: "50000.00",
      reason: "Koreksi saldo",
      operationKey: "wallet-decrease",
    });
    expect(await prisma.wallet.findUnique({ where: { id: 1 }, select: { stokSaldo: true } })).toEqual({ stokSaldo: 25_000_000n });
    expect(await prisma.kasMasuk.findUnique({ where: { id: correction.id }, select: { nominal: true, origin: true, walletId: true } }))
      .toEqual({ nominal: 5_000_000n, origin: "wallet_adjustment", walletId: 1 });
    await expect(deleteManualCash(admin, { direction: "in", id: correction.id, operationKey: "delete-adjustment-cash" }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });
});
