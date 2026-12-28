import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyFullSchema, removeDatabase } from "./domain-test-helper";

const fixture = vi.hoisted(() => ({
  filename: process.cwd() + "\\domain-seed-demo-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
}));

vi.mock("../lib/server/db", async () => {
  const { PrismaClient } = await import("../generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  return { prisma: new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: fixture.filename, timeout: 5_000 }) }) };
});

import { prisma } from "../lib/server/db";
import { seedDemo } from "../prisma/seed-demo";

const config = { username: "admin", password: "demo-password", name: "Administrator" };

beforeAll(async () => {
  applyFullSchema(fixture.filename);
  await seedDemo(config);
}, 60_000);

afterAll(async () => {
  await prisma.$disconnect();
  removeDatabase(fixture.filename);
});

describe("demo seed", () => {
  it("fills every business table and every service status in each branch", async () => {
    const counts = await Promise.all([
      prisma.cabang.count(), prisma.pelanggan.count(), prisma.sparepart.count(), prisma.jasaService.count(), prisma.wallet.count(),
      prisma.penjualanItem.count(), prisma.pembayaranPiutang.count(), prisma.serviceJasa.count(), prisma.serviceSparepart.count(),
      prisma.topUp.count(), prisma.kasMasuk.count(), prisma.kasKeluar.count(),
    ]);
    expect(Math.min(...counts)).toBeGreaterThan(0);
    const statuses = await prisma.service.groupBy({ by: ["cabangId", "status"] });
    expect(statuses).toHaveLength(6);
    expect(await prisma.retur.groupBy({ by: ["tipe"] })).toHaveLength(2);
    expect(await prisma.penjualan.groupBy({ by: ["statusPembayaran"] })).toHaveLength(2);
  });

  it("dates rows in the past, with matching receipt numbers and cash that never goes negative", async () => {
    const sales = await prisma.penjualan.findMany({ orderBy: { id: "asc" } });
    expect(sales.at(-1)!.tanggal!.getTime() - sales[0].tanggal!.getTime()).toBeGreaterThan(40 * 86_400_000);
    for (const sale of sales) {
      const local = new Date(sale.tanggal!.getTime() + 8 * 3_600_000).toISOString().slice(0, 10).replaceAll("-", "");
      expect(sale.noNota).toContain(`PJ-${local}-`);
    }
    for (const { id } of await prisma.cabang.findMany()) {
      const [cashIn, cashOut] = await Promise.all([
        prisma.kasMasuk.findMany({ where: { cabangId: id } }),
        prisma.kasKeluar.findMany({ where: { cabangId: id } }),
      ]);
      const rows = [...cashIn.map((row) => ({ at: row.tanggal!.getTime(), value: row.nominal })), ...cashOut.map((row) => ({ at: row.tanggal!.getTime(), value: -row.nominal }))]
        .sort((left, right) => left.at - right.at);
      expect(rows.at(-1)!.at).toBeLessThanOrEqual(Date.now());
      let balance = 0n;
      for (const row of rows) {
        balance += row.value;
        expect(balance >= 0n).toBe(true);
      }
    }
  });

  it("refuses a database that already has data and changes nothing", async () => {
    const before = await prisma.mutationRequest.count();
    await expect(seedDemo({ ...config, username: "other" })).rejects.toThrow(/sudah berisi data/);
    expect(await prisma.mutationRequest.count()).toBe(before);
    expect(await prisma.user.count({ where: { username: "other" } })).toBe(0);
  });
});
