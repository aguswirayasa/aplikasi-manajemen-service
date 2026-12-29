import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyFullSchema,
  clearDatabase,
  removeDatabase,
  runDomainWorker,
  type WorkerResponse,
} from "./domain-test-helper";

const fixture = vi.hoisted(() => ({
  filename: process.cwd() + "\\domain-repairs-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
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
import { completeRepair, deleteRepair, payRepair, saveRepair } from "../lib/server/repairs";

const admin: Actor = { id: 1, role: "admin", branchId: null };
const cashier: Actor = { id: 2, role: "teknisi", branchId: 1 };

async function seed(): Promise<void> {
  await prisma.cabang.create({
    data: { id: 1, nama: "Cabang Satu", namaNormalized: "cabang-satu", aktif: true },
  });
  await prisma.user.createMany({
    data: [
      { id: 1, username: "admin", password: "test", namaLengkap: "Admin", role: "admin", aktif: true },
      { id: 2, username: "cashier", password: "test", namaLengkap: "Teknisi Dua", role: "teknisi", cabangId: 1, aktif: true },
      { id: 3, username: "technician", password: "test", namaLengkap: "Teknisi", role: "teknisi", cabangId: 1, aktif: true },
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
        hargaBeli: 1_000_000n,
        hargaJual: 2_000_000n,
        stok: 0,
        cabangId: 1,
      },
    ],
  });
  await prisma.jasaService.create({
    data: { id: 1, nama: "Jasa Servis", harga: 5_000_000n },
  });
}

function repairInput(operationKey: string, overrides: Record<string, unknown> = {}) {
  return {
    branchId: 1,
    customer: "Pelanggan Service",
    phone: "081234",
    device: "Telepon",
    problem: "Layar rusak",
    technicianId: 3,
    jasaIds: [1],
    parts: [{ sparepartId: 1, quantity: 1 }],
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

describe("repair mutations on a full file-backed SQLite schema", () => {
  it("deducts parts at intake, takes no cash at completion, and takes cash once when paid", async () => {
    const first = await saveRepair(cashier, repairInput("repair-intake"));
    expect(first).toMatchObject({ id: 1 });
    expect(first.receipt).toMatch(/^SV-\d{8}-0001$/);

    const service = await prisma.service.findUnique({ where: { id: first.id } });
    expect(service).toMatchObject({
      status: "proses",
      totalJasa: 5_000_000n,
      totalSparepart: 15_000_000n,
      total: 20_000_000n,
      labaJasa: 5_000_000n,
      labaSparepart: 5_000_000n,
    });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 3 });
    expect(await prisma.kasMasuk.count()).toBe(0);

    await expect(payRepair(admin, { id: first.id, operationKey: "repair-pay-too-early" }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    await expect(completeRepair(cashier, { id: first.id, operationKey: "repair-complete" }))
      .resolves.toEqual({ id: first.id, status: "selesai" });
    await expect(completeRepair(cashier, { id: first.id, operationKey: "repair-complete-again" }))
      .resolves.toEqual({ id: first.id, status: "selesai" });
    expect(await prisma.service.findUnique({ where: { id: first.id }, select: { status: true } })).toEqual({ status: "selesai" });
    expect(await prisma.kasMasuk.count()).toBe(0);

    await expect(payRepair(cashier, { id: first.id, operationKey: "repair-pay-technician" }))
      .rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect(await prisma.service.findUnique({ where: { id: first.id }, select: { status: true } })).toEqual({ status: "selesai" });
    expect(await prisma.kasMasuk.count()).toBe(0);

    await expect(payRepair(admin, { id: first.id, operationKey: "repair-pay" }))
      .resolves.toEqual({ id: first.id, status: "dibayar" });
    await expect(payRepair(admin, { id: first.id, operationKey: "repair-pay-again" }))
      .resolves.toEqual({ id: first.id, status: "dibayar" });
    await expect(completeRepair(cashier, { id: first.id, operationKey: "repair-complete-after-pay" }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.service.findUnique({ where: { id: first.id }, select: { status: true } })).toEqual({ status: "dibayar" });
    expect(await prisma.kasMasuk.findMany({ select: { nominal: true, origin: true, serviceId: true } })).toEqual([
      { nominal: 20_000_000n, origin: "service", serviceId: first.id },
    ]);
  });

  it("rolls back old-stock restoration and replacement writes when a later replacement part fails", async () => {
    const first = await saveRepair(cashier, repairInput("repair-before-edit"));
    await expect(saveRepair(cashier, repairInput("repair-edit-fails", {
      id: first.id,
      customer: "Tidak Tersimpan",
      parts: [
        { sparepartId: 1, quantity: 1 },
        { sparepartId: 2, quantity: 1 },
      ],
    }))).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    expect(await prisma.service.findUnique({
      where: { id: first.id },
      include: { itemsSparepart: true, itemsJasa: true },
    })).toMatchObject({
      pelanggan: "Pelanggan Service",
      status: "proses",
      total: 20_000_000n,
      itemsSparepart: [{ sparepartId: 1, jumlah: 1 }],
      itemsJasa: [{ jasaId: 1, harga: 5_000_000n }],
    });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 3 });
    expect(await prisma.sparepart.findUnique({ where: { id: 2 }, select: { stok: true } })).toEqual({ stok: 0 });
    expect(await prisma.kasMasuk.count()).toBe(0);
    expect(await prisma.mutationRequest.count({ where: { key: "repair-edit-fails" } })).toBe(0);
  });

  it("binds a durable edit key to the repair id", async () => {
    const first = await saveRepair(cashier, repairInput("repair-target-first"));
    const second = await saveRepair(cashier, repairInput("repair-target-second"));
    const edit = repairInput("repair-shared-edit", { id: first.id, customer: "Target Pertama" });

    await expect(saveRepair(cashier, edit)).resolves.toMatchObject({ id: first.id });
    await expect(saveRepair(cashier, { ...edit, id: second.id }))
      .rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    expect(await prisma.service.findUnique({ where: { id: second.id }, select: { pelanggan: true } }))
      .toEqual({ pelanggan: "Pelanggan Service" });
  });

  it("allocates a new branch receipt when admin moves a repair", async () => {
    await prisma.cabang.create({ data: { id: 2, nama: "Cabang Dua", namaNormalized: "cabang-dua", aktif: true } });
    await prisma.user.create({ data: { id: 4, username: "technician-two", password: "test", namaLengkap: "Teknisi Dua", role: "teknisi", cabangId: 2, aktif: true } });
    await prisma.sparepart.create({
      data: { id: 3, kode: "SP-3", kodeNormalized: "sp-3", nama: "Part Tiga", hargaBeli: 10_000_000n, hargaJual: 15_000_000n, stok: 4, cabangId: 2 },
    });
    const existing = await saveRepair(admin, repairInput("repair-existing-branch-two", {
      branchId: 2,
      technicianId: 4,
      parts: [{ sparepartId: 3, quantity: 1 }],
    }));
    const first = await saveRepair(cashier, repairInput("repair-before-move"));

    const moved = await saveRepair(admin, repairInput("repair-move", {
      id: first.id,
      branchId: 2,
      technicianId: 4,
      parts: [{ sparepartId: 3, quantity: 1 }],
    }));
    const created = await saveRepair(admin, repairInput("repair-after-move", {
      branchId: 2,
      technicianId: 4,
      parts: [{ sparepartId: 3, quantity: 1 }],
    }));

    expect(existing.receipt).toMatch(/^SV-\d{8}-0001$/);
    expect(moved.receipt).toMatch(/^SV-\d{8}-0002$/);
    expect(created.receipt).toMatch(/^SV-\d{8}-0003$/);
    expect(await prisma.service.findUnique({ where: { id: first.id }, select: { cabangId: true, noNota: true } }))
      .toEqual({ cabangId: 2, noNota: moved.receipt });
  });

  it("validates technician ownership, forbids teknisi edits after completion, and lets admin sync/delete paid cash", async () => {
    await expect(saveRepair(cashier, repairInput("bad-technician", { technicianId: 1 })))
      .rejects.toMatchObject({ code: "VALIDATION", status: 422 });
    expect(await prisma.service.count()).toBe(0);

    const first = await saveRepair(cashier, repairInput("completed-source"));
    await completeRepair(cashier, { id: first.id, operationKey: "completed-source-finish" });
    const before = await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } });

    await expect(saveRepair(cashier, repairInput("cashier-completed-edit", {
      id: first.id,
      customer: "Kasir Tidak Boleh",
    }))).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual(before);

    const edited = await saveRepair(admin, repairInput("admin-completed-edit", {
      id: first.id,
      customer: "Admin Mengubah",
      branchId: 1,
      technicianId: null,
      parts: [],
    }));
    expect(edited).toEqual({ id: first.id, receipt: first.receipt });
    expect(await prisma.service.findUnique({ where: { id: first.id }, select: { pelanggan: true, total: true, status: true } }))
      .toEqual({ pelanggan: "Admin Mengubah", total: 5_000_000n, status: "selesai" });
    expect(await prisma.kasMasuk.count()).toBe(0);

    await payRepair(admin, { id: first.id, operationKey: "completed-source-pay" });
    await expect(saveRepair(cashier, repairInput("cashier-paid-edit", { id: first.id })))
      .rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    await saveRepair(admin, repairInput("admin-paid-edit", { id: first.id, technicianId: null }));
    expect(await prisma.kasMasuk.findUnique({ where: { serviceId: first.id }, select: { nominal: true } }))
      .toEqual({ nominal: 20_000_000n });
    await saveRepair(admin, repairInput("admin-paid-edit-again", { id: first.id, technicianId: null, parts: [] }));
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 4 });
    expect(await prisma.kasMasuk.findUnique({ where: { serviceId: first.id }, select: { nominal: true, origin: true } }))
      .toEqual({ nominal: 5_000_000n, origin: "service" });

    await expect(deleteRepair(admin, { id: first.id, operationKey: "admin-delete-completed" })).resolves.toEqual({ id: first.id });
    expect(await prisma.service.count()).toBe(0);
    expect(await prisma.kasMasuk.count()).toBe(0);
    expect(await prisma.sparepart.findUnique({ where: { id: 1 }, select: { stok: true } })).toEqual({ stok: 4 });
  });

  it("allows concurrent payment attempts to converge on one cash row", async () => {
    const first = await saveRepair(cashier, repairInput("race-repair-intake"));
    await completeRepair(cashier, { id: first.id, operationKey: "race-repair-complete" });
    const [left, right] = await Promise.all([
      runDomainWorker(fixture.filename, {
        command: "payRepair",
        actor: admin,
        input: { id: first.id, operationKey: "race-pay-left" },
      }),
      runDomainWorker(fixture.filename, {
        command: "payRepair",
        actor: admin,
        input: { id: first.id, operationKey: "race-pay-right" },
      }),
    ]);

    expect(workerOk(left)).toBe(true);
    expect(workerOk(right)).toBe(true);
    expect(await prisma.service.findUnique({ where: { id: first.id }, select: { status: true } })).toEqual({ status: "dibayar" });
    expect(await prisma.kasMasuk.count({ where: { serviceId: first.id, origin: "service" } })).toBe(1);
  });
});
