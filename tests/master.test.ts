import Database from "better-sqlite3";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => {
  const filename = `${process.cwd()}\\master-test-${process.pid}.db`;
  process.env.DATABASE_URL = `file:${filename}`;
  process.env.AUTH_SECRET = "a".repeat(32);
  process.env.NEXTAUTH_URL = "http://service.test";
  return { filename };
});

vi.mock("../lib/server/db", async () => {
  const { PrismaClient } = await import("../generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: fixture.filename, timeout: 5_000 }),
  });
  return { prisma: client };
});

import { prisma } from "../lib/server/db";
import {
  MasterConflictError,
  MasterValidationError,
  deleteMaster,
  listMaster,
  lookupSparepartByCode,
  masterErrorResponse,
  saveBranch,
  saveCustomer,
  saveJasa,
  saveSparepart,
  saveUser,
  saveWallet,
  type MasterKind,
} from "../lib/server/master";
import { AccessDeniedError, NotFoundError, type Actor } from "../server/access";
import { hashPassword } from "../server/passwords";

const admin: Actor = { id: 1, role: "admin", branchId: null };
const branchTechnician: Actor = { id: 2, role: "teknisi", branchId: 1 };
const technician: Actor = { id: 3, role: "teknisi", branchId: 1 };
const foreignTechnician: Actor = { id: 4, role: "teknisi", branchId: 2 };

function applySchema(): void {
  const db = new Database(fixture.filename);
  db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "0_legacy", "migration.sql"), "utf8"));
  db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "20260910000000_target_integrity", "migration.sql"), "utf8"));
  db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "20260911000000_master_integrity", "migration.sql"), "utf8"));
  db.close();
}

async function clearDatabase(): Promise<void> {
  const db = new Database(fixture.filename);
  db.pragma("foreign_keys = OFF");
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  for (const { name } of tables) db.prepare(`DELETE FROM "${name.replaceAll('"', '""')}"`).run();
  db.prepare("DELETE FROM sqlite_sequence").run();
  db.pragma("foreign_keys = ON");
  db.close();
}

async function seed(): Promise<void> {
  const branch1 = await saveBranch(admin, { nama: "Cabang Satu", alamat: "Alamat 1", telepon: "081" });
  const branch2 = await saveBranch(admin, { nama: "Cabang Dua" });
  await saveUser(admin, {
    username: "admin",
    password: "admin-password",
    namaLengkap: "Administrator",
    role: "admin",
  });
  await saveUser(admin, {
    username: "branchTechnician",
    password: "branchTechnician-password",
    namaLengkap: "Branch Technician",
    role: "teknisi",
    cabangId: branch1.id,
  });
  await saveUser(admin, {
    username: "technician",
    password: "technician-password",
    namaLengkap: "Technician",
    role: "teknisi",
    cabangId: branch1.id,
  });
  await saveUser(admin, {
    username: "foreign-tech",
    password: "foreign-password",
    namaLengkap: "Foreign Technician",
    role: "teknisi",
    cabangId: branch2.id,
  });
}

beforeAll(async () => {
  applySchema();
  await prisma.$connect();
});

beforeEach(async () => {
  await clearDatabase();
  await seed();
});

afterAll(async () => {
  await prisma.$disconnect();
  try { rmSync(fixture.filename, { force: true }); } catch { /* adapter cleanup is best effort */ }
});

describe("master reads", () => {
  it("paginates every master at ten rows and filters within actor scope", async () => {
    for (let index = 0; index < 11; index += 1) {
      await saveCustomer(branchTechnician, { name: `Customer ${index}`, branchId: 1 });
    }
    await saveCustomer(foreignTechnician, { name: "Foreign Customer", branchId: 2 });
    const firstPage = await listMaster(branchTechnician, "pelanggan", { search: "customer", page: 1 });
    expect(firstPage.pageSize).toBe(10);
    expect(firstPage.total).toBe(11);
    expect(firstPage.items).toHaveLength(10);
    expect(firstPage.items.every((item) => "cabangId" in item && item.cabangId === 1)).toBe(true);

    const allBranches = await listMaster(admin, "pelanggan", { page: 1 });
    expect(allBranches.total).toBe(12);
    expect(allBranches.items).toHaveLength(10);
  });

  it("exposes only safe DTO fields and serializes money as decimal strings", async () => {
    await saveSparepart(admin, { branchId: 1,
      code: "SP-1",
      name: "Part",
      buyPrice: "98000.25",
      sellPrice: "150000.25",
      stock: 4,
    });
    await saveWallet(admin, { branchId: 1,
      name: "Wallet",
      defaultFee: "2000.50",
      openingBalance: "100000.00",
    });
    const parts = await listMaster(branchTechnician, "sparepart", {});
    const wallets = await listMaster(admin, "wallet", {});
    expect(parts.items[0]).toEqual(expect.objectContaining({ hargaBeli: "98000.25", hargaJual: "150000.25", stok: 4 }));
    expect(wallets.items[0]).toEqual(expect.objectContaining({ stokSaldo: "100000.00", biayaAdminDefault: "2000.50" }));
    expect(JSON.stringify(parts.items[0])).not.toContain("password");
  });

  it("filters admin user reads by an explicitly selected branch", async () => {
    const branchOneUsers = await listMaster(admin, "users", { branchId: 1 });
    expect(branchOneUsers.items).toHaveLength(2);
    expect(branchOneUsers.items.every((item) => "cabangId" in item && item.cabangId === 1)).toBe(true);
    const allUsers = await listMaster(admin, "users", {});
    expect(allUsers.total).toBe(4);
  });
});

describe("role matrix and branch ownership", () => {
  it.each([
    ["sparepart" as MasterKind],
    ["wallet" as MasterKind],
    ["jasa" as MasterKind],
    ["pelanggan" as MasterKind],
  ])("denies teknisi deletes of %s", async (kind) => {
    await expect(deleteMaster(technician, kind, 999)).rejects.toBeInstanceOf(MasterConflictError);
  });

  it("allows teknisi to add but not edit customers, only in their own branch", async () => {
    const created = await saveCustomer(branchTechnician, { name: "Own Customer" });
    expect(created.id).toBeGreaterThan(0);
    await expect(saveCustomer(branchTechnician, { id: created.id, name: "Updated" })).rejects.toMatchObject({ status: 403 });
    await expect(prisma.pelanggan.findUnique({ where: { id: created.id } })).resolves.toMatchObject({ nama: "Own Customer" });
    await expect(saveCustomer(branchTechnician, { name: "Leak", branchId: 2 })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(saveCustomer(admin, { id: created.id, name: "Updated" })).resolves.toMatchObject({ id: created.id });
    await expect(deleteMaster(technician, "pelanggan", created.id)).rejects.toBeInstanceOf(MasterConflictError);
  });

  it("keeps sparepart, jasa and wallet read-only for teknisi and hides wallet", async () => {
    await expect(saveSparepart(technician, { code: "NO", name: "No", buyPrice: "1.00", sellPrice: "2.00", stock: 1 })).rejects.toBeInstanceOf(MasterConflictError);
    await expect(saveJasa(technician, { name: "No", price: "1.00" })).rejects.toBeInstanceOf(MasterConflictError);
    await expect(saveWallet(technician, { name: "No", defaultFee: "1.00" })).rejects.toBeInstanceOf(MasterConflictError);
    await saveSparepart(admin, { branchId: 1, code: "SP-1", name: "Part", buyPrice: "1.00", sellPrice: "2.00", stock: 2 });
    await expect(listMaster(technician, "sparepart", {})).resolves.toMatchObject({ total: 1 });
    await expect(listMaster(technician, "jasa", {})).resolves.toBeDefined();
    await expect(listMaster(technician, "wallet", {})).rejects.toBeInstanceOf(MasterConflictError);
    await expect((await import("../lib/server/master")).lookupWallets(technician, 1)).rejects.toBeInstanceOf(MasterConflictError);
  });

  it("turns direct foreign IDs into not found", async () => {
    const foreign = await saveCustomer(foreignTechnician, { name: "Foreign" });
    await expect(saveCustomer(branchTechnician, { id: foreign.id, name: "No leak" })).rejects.toBeInstanceOf(MasterConflictError);
    await expect((await import("../lib/server/master")).lookupCustomers(branchTechnician, 2)).rejects.toBeInstanceOf(NotFoundError);
    await expect((await import("../lib/server/master")).lookupSpareparts(branchTechnician, 2)).rejects.toBeInstanceOf(NotFoundError);
    await expect(lookupSparepartByCode(branchTechnician, 2, "SP-1")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("database-backed integrity", () => {
  it("enforces the three-branch cap including inactive rows under concurrent creation", async () => {
    await prisma.cabang.update({ where: { id: 2 }, data: { aktif: false } });
    const results = await Promise.allSettled([
      saveBranch(admin, { nama: "Cabang Tiga" }),
      saveBranch(admin, { nama: "Cabang Empat" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.cabang.count()).toBe(3);
  });

  it("proves the branch cap trigger with two independent SQLite connections", async () => {
    const first = new Database(fixture.filename, { timeout: 5_000 });
    const second = new Database(fixture.filename, { timeout: 5_000 });
    try {
      first.exec("BEGIN IMMEDIATE");
      first.prepare("INSERT INTO cabang (nama, nama_normalized, aktif) VALUES (?, ?, ?)").run("Cabang Tiga", "cabang tiga", 1);
      first.exec("COMMIT");

      second.exec("BEGIN IMMEDIATE");
      expect(() => second.prepare("INSERT INTO cabang (nama, nama_normalized, aktif) VALUES (?, ?, ?)").run("Cabang Empat", "cabang empat", 1)).toThrow(/maximum three branches/i);
      second.exec("ROLLBACK");
    } finally {
      first.close();
      second.close();
    }
  });

  it("rejects simultaneous normalized sparepart and wallet duplicates", async () => {
    const partResults = await Promise.allSettled([
      saveSparepart(admin, { branchId: 1, code: "  sp-duplicate ", name: "One", buyPrice: "1.00", sellPrice: "2.00", stock: 1 }),
      saveSparepart(admin, { branchId: 1, code: "SP-DUPLICATE", name: "Two", buyPrice: "1.00", sellPrice: "2.00", stock: 1 }),
    ]);
    expect(partResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const walletResults = await Promise.allSettled([
      saveWallet(admin, { branchId: 1, name: "  eWallet ", defaultFee: "1.00" }),
      saveWallet(admin, { branchId: 1, name: "EWALLET", defaultFee: "1.00" }),
    ]);
    expect(walletResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  });

  it("rejects deletes for referenced branch, user, sparepart, jasa and wallet rows", async () => {
    const part = await saveSparepart(admin, { branchId: 1, code: "SP-1", name: "Part", buyPrice: "1.00", sellPrice: "2.00", stock: 2 });
    const wallet = await saveWallet(admin, { branchId: 1, name: "Wallet", defaultFee: "1.00" });
    const jasa = await saveJasa(admin, { name: "Jasa", price: "5.00" });
    await prisma.penjualan.create({
      data: {
        noNota: "J-1", total: 2_00n, diskon: 0n, laba: 1_00n, dibayar: 2_00n, sisa: 0n, initialPayment: 2_00n,
        cabangId: 1, userId: 2, statusPembayaran: "lunas", status: "selesai",
        items: { create: { sparepartId: part.id, jumlah: 1, hargaBeli: 1_00n, hargaJual: 2_00n, subtotal: 2_00n, laba: 1_00n } },
      },
    });
    await prisma.service.create({
      data: {
        noNota: "S-1", pelanggan: "Customer", cabangId: 1, userId: 2,
        itemsJasa: { create: { jasaId: jasa.id, harga: 5_00n } },
      },
    });
    await prisma.topUp.create({
      data: { noNota: "T-1", walletId: wallet.id, nominal: 10_00n, biayaAdmin: 1_00n, totalBayar: 11_00n, userId: 2, cabangId: 1 },
    });
    await expect(deleteMaster(admin, "cabang", 1)).rejects.toBeInstanceOf(MasterConflictError);
    await expect(deleteMaster(admin, "users", 2)).rejects.toBeInstanceOf(MasterConflictError);
    await expect(deleteMaster(admin, "sparepart", part.id)).rejects.toBeInstanceOf(MasterConflictError);
    await expect(deleteMaster(admin, "jasa", jasa.id)).rejects.toBeInstanceOf(MasterConflictError);
    await expect(deleteMaster(admin, "wallet", wallet.id)).rejects.toBeInstanceOf(MasterConflictError);
  });
});

describe("wallet and user mutation rules", () => {
  it("does not mutate wallet balance during edits, even when openingBalance is supplied", async () => {
    const wallet = await saveWallet(admin, { branchId: 1, name: "Wallet", defaultFee: "2.00", openingBalance: "100.00" });
    await expect(saveWallet(admin, { id: wallet.id, branchId: 2, name: "Moved", defaultFee: "2.00" })).rejects.toBeInstanceOf(MasterConflictError);
    await saveWallet(admin, { id: wallet.id, name: "Renamed", defaultFee: "3.00", openingBalance: "999.00" });
    const persisted = await prisma.wallet.findUnique({ where: { id: wallet.id }, select: { nama: true, stokSaldo: true, biayaAdminDefault: true } });
    expect(persisted).toEqual({ nama: "Renamed", stokSaldo: 10000n, biayaAdminDefault: 300n });
  });

  it("increments authVersion for security-sensitive user changes and protects final active admin", async () => {
    const user = await saveUser(admin, { username: "worker", password: "password", namaLengkap: "Worker", role: "teknisi", cabangId: 1 });
    const current = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { authVersion: true } });
    await saveUser(admin, { id: user.id, username: "worker", password: "new-password", namaLengkap: "Worker 2", role: "teknisi", cabangId: 2, aktif: false });
    const changed = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { authVersion: true, cabangId: true, role: true, aktif: true } });
    expect(changed.authVersion).toBe(current.authVersion + 1);
    expect(changed).toMatchObject({ cabangId: 2, role: "teknisi", aktif: false });
    await expect(saveUser(admin, { id: 1, username: "admin", namaLengkap: "Administrator", role: "teknisi", aktif: true, cabangId: 1 })).rejects.toBeInstanceOf(MasterConflictError);
    await expect(deleteMaster(admin, "users", 1)).rejects.toBeInstanceOf(MasterConflictError);
  });

  it("rejects invalid master payloads at the server boundary", async () => {
    await expect(saveSparepart(admin, { branchId: 1, code: " ", name: "Part", buyPrice: "1.00", sellPrice: "2.00", stock: 1 })).rejects.toBeInstanceOf(MasterValidationError);
    await expect(saveWallet(admin, { branchId: 1, name: "Wallet", defaultFee: "1.001" })).rejects.toBeInstanceOf(MasterValidationError);
    await expect(saveUser(admin, { username: "retired-role", password: "pass", namaLengkap: "Kasir", role: "kasir" as "teknisi", cabangId: 1 })).rejects.toBeInstanceOf(MasterValidationError);
    await expect(saveUser(admin, { username: "missing-branch", password: "pass", namaLengkap: "No Branch", role: "teknisi" })).rejects.toBeInstanceOf(MasterValidationError);
    await expect(saveSparepart(admin, { branchId: 1, code: "LOSS", name: "Loss", buyPrice: "100.00", sellPrice: "99.00", stock: 1 })).rejects.toBeInstanceOf(MasterValidationError);
    const movablePart = await saveSparepart(admin, { branchId: 1, code: "MOVE", name: "Move", buyPrice: "1.00", sellPrice: "2.00", stock: 1 });
    await expect(saveSparepart(admin, { id: movablePart.id, code: "MOVE", name: "Move", buyPrice: "1.00", sellPrice: "2.00", stock: 1, branchId: 2 })).rejects.toBeInstanceOf(MasterConflictError);
    await expect(saveUser(admin, { username: "long-password", password: "a".repeat(73), namaLengkap: "Long", role: "teknisi", cabangId: 1 })).rejects.toBeInstanceOf(MasterValidationError);
  });

  it("accepts bcrypt passwords at 72 UTF-8 bytes and rejects the next byte", async () => {
    await expect(hashPassword("é".repeat(36))).resolves.toMatch(/\$2[aby]\$/);
    await expect(hashPassword(`${"é".repeat(35)}aé`)).rejects.toThrow();
  });

  it("returns a non-sensitive request ID for unexpected lookup errors", () => {
    expect(masterErrorResponse(new Error("database unavailable"))).toEqual({
      status: 500,
      body: expect.objectContaining({ error: "Terjadi kesalahan", code: "INTERNAL_ERROR", requestId: expect.any(String) }),
    });
  });
});
