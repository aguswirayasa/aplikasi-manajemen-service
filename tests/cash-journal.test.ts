import { readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyFullSchema, clearDatabase, removeDatabase } from "./domain-test-helper";

const fixture = vi.hoisted(() => ({
  filename: process.cwd() + "\\domain-cash-journal-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
}));

vi.mock("../lib/server/db", async () => {
  const { PrismaClient } = await import("../generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  return { prisma: new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: fixture.filename, timeout: 5_000 }) }) };
});

import { prisma } from "../lib/server/db";
import { getCashJournal } from "../lib/server/cash-journal";
import type { Actor } from "../server/access";

const admin: Actor = { id: 1, role: "admin", branchId: null };

beforeAll(async () => {
  applyFullSchema(fixture.filename);
  await prisma.$connect();
});

beforeEach(async () => {
  clearDatabase(fixture.filename);
  await prisma.cabang.createMany({
    data: [
      { id: 1, nama: "Pusat", namaNormalized: "pusat", aktif: true },
      { id: 2, nama: "Timur", namaNormalized: "timur", aktif: true },
    ],
  });
  await prisma.user.create({ data: { id: 1, username: "admin", password: "test", namaLengkap: "Admin", role: "admin", aktif: true } });
});

afterAll(async () => {
  await prisma.$disconnect();
  removeDatabase(fixture.filename);
});

const cashIn = (id: number, tanggal: string | null, nominal: bigint, cabangId = 1) =>
  prisma.kasMasuk.create({ data: { id, tanggal: tanggal ? new Date(tanggal) : null, sumber: "manual", nominal, keterangan: "Masuk " + id, cabangId, userId: 1, origin: "manual" } });
const cashOut = (id: number, tanggal: string, nominal: bigint, cabangId = 1) =>
  prisma.kasKeluar.create({ data: { id, tanggal: new Date(tanggal), keperluan: "manual", nominal, keterangan: null, cabangId, userId: 1, origin: "manual" } });

describe("cash journal", () => {
  it("carries the opening balance and runs a balance over debit and kredit in date order", async () => {
    await cashIn(1, null, 5_000n);
    // 2026-12-01 starts at 2026-11-30T16:00Z in Asia/Makassar.
    await cashIn(2, "2026-11-30T15:59:59Z", 10_000n);
    await cashOut(1, "2026-12-02T03:00:00Z", 40_000n);
    await cashIn(3, "2026-11-30T16:00:00Z", 20_000n);
    await cashIn(4, "2026-12-03T03:00:00Z", 7_000n, 2);
    await cashIn(5, "2026-12-31T16:00:00Z", 99_000n);

    const branch = await getCashJournal(admin, { branchId: 1, from: "2026-12-01", to: "2026-12-31" });
    expect(branch).toMatchObject({ openingBalance: "150.00", totalDebit: "200.00", totalCredit: "400.00", closingBalance: "-50.00" });
    expect(branch.rows.map(({ item, debit, credit, balance }) => [item, debit, credit, balance])).toEqual([
      ["Masuk 3", "200.00", null, "350.00"],
      ["Kas keluar manual", null, "400.00", "-50.00"],
    ]);

    const all = await getCashJournal(admin, { from: "2026-12-01", to: "2026-12-31" });
    expect(all.closingBalance).toBe("20.00");
    expect(all.rows.map((row) => row.branchName)).toEqual(["Pusat", "Pusat", "Timur"]);
  });

  it("rejects invalid and reversed periods", async () => {
    await expect(getCashJournal(admin, { from: "2026-13-01", to: "2026-12-31" })).rejects.toThrow("tidak valid");
    await expect(getCashJournal(admin, { from: "2026-12-31", to: "2026-12-01" })).rejects.toThrow("Periode jurnal kas tidak valid");
  });
});

describe("service_paid_status migration", () => {
  it("marks only completed services with recorded cash as dibayar", () => {
    const db = new Database(fixture.filename);
    try {
      const service = db.prepare("INSERT INTO service (id, no_nota, pelanggan, cabang_id, user_id, status) VALUES (?, ?, 'Ani', 1, 1, ?)");
      for (const [id, status] of [[1, "selesai"], [2, "selesai"], [3, "proses"], [4, "selesai"]] as const) service.run(id, "SV-" + id, status);
      const cash = db.prepare("INSERT INTO kas_masuk (sumber, referensi_id, nominal, cabang_id, user_id, origin, service_id) VALUES (?, ?, 100, 1, 1, ?, ?)");
      cash.run("service", null, "service", 1);
      cash.run("penjualan", 2, "legacy_unresolved", null);
      cash.run("service", 4, "legacy_unresolved", null);

      db.exec(readFileSync(join(process.cwd(), "prisma/migrations/20261228000000_service_paid_status/migration.sql"), "utf8"));

      expect(db.prepare("SELECT status FROM service ORDER BY id").pluck().all()).toEqual(["dibayar", "selesai", "proses", "dibayar"]);
    } finally {
      db.close();
    }
  });
});
