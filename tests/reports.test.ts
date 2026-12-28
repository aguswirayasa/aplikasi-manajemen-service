import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyFullSchema,
  clearDatabase,
  removeDatabase,
} from "./domain-test-helper";

const fixture = vi.hoisted(() => ({
  filename: process.cwd() + "\\reports-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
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
import { getDashboard, getReport, renderReportCsv } from "../lib/server/reports";
import { AccessDeniedError, type Actor } from "../server/access";

const admin: Actor = { id: 1, role: "admin", branchId: null };
const cashier: Actor = { id: 2, role: "admin", branchId: null }; // only admin records sales, top-ups, cash, returns and receivables

const localDay = "2026-10-01";
const atLocalStart = new Date("2026-09-30T16:00:00.000Z");
const atLocalEnd = new Date("2026-10-01T15:59:59.999Z");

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
    ],
  });
  await prisma.sparepart.createMany({
    data: [
      { id: 1, kode: "SP-1", kodeNormalized: "sp-1", nama: "Part Satu", hargaBeli: 9_800_000n, hargaJual: 15_000_000n, stok: 3, cabangId: 1 },
      { id: 2, kode: "SP-2", kodeNormalized: "sp-2", nama: "Part Dua", hargaBeli: 4_000_000n, hargaJual: 6_000_000n, stok: 2, cabangId: 2 },
    ],
  });
  await prisma.jasaService.create({ data: { id: 1, nama: "Ganti LCD", harga: 10_000_000n } });
  await prisma.wallet.create({
    data: { id: 1, nama: "DANA", namaNormalized: "dana", stokSaldo: 50_000_000n, biayaAdminDefault: 200_000n, cabangId: 1 },
  });

  await prisma.penjualan.createMany({
    data: [
      {
        id: 1,
        noNota: "PJ-20261001-0001",
        tanggal: atLocalStart,
        pelanggan: "=formula",
        total: 29_000_000n,
        diskon: 1_000_000n,
        laba: 9_000_000n,
        statusPembayaran: "kasbon",
        dibayar: 5_000_000n,
        initialPayment: 5_000_000n,
        sisa: 24_000_000n,
        cabangId: 1,
        userId: 2,
        status: "selesai",
      },
      {
        id: 2,
        noNota: "PJ-20261001-0002",
        tanggal: atLocalEnd,
        pelanggan: "Manual debt",
        total: 30_000_000n,
        diskon: 0n,
        laba: 0n,
        statusPembayaran: "kasbon",
        dibayar: 5_000_000n,
        initialPayment: 5_000_000n,
        sisa: 25_000_000n,
        cabangId: 1,
        userId: 2,
        status: "selesai",
      },
      {
        id: 3,
        noNota: "PJ-20261001-0003",
        tanggal: atLocalStart,
        pelanggan: "Branch two",
        total: 10_000_000n,
        diskon: 0n,
        laba: 2_000_000n,
        statusPembayaran: "lunas",
        dibayar: 10_000_000n,
        initialPayment: 10_000_000n,
        sisa: 0n,
        cabangId: 2,
        userId: 1,
        status: "selesai",
      },
      {
        id: 4,
        noNota: "PJ-BEFORE",
        tanggal: new Date("2026-09-30T15:59:59.999Z"),
        pelanggan: "Outside",
        total: 99_000_000n,
        diskon: 0n,
        laba: 1_000_000n,
        statusPembayaran: "lunas",
        dibayar: 99_000_000n,
        initialPayment: 99_000_000n,
        sisa: 0n,
        cabangId: 1,
        userId: 2,
        status: "selesai",
      },
      {
        id: 5,
        noNota: "PJ-AFTER",
        tanggal: new Date("2026-10-01T16:00:00.000Z"),
        pelanggan: "Exclusive end",
        total: 99_000_000n,
        diskon: 0n,
        laba: 1_000_000n,
        statusPembayaran: "lunas",
        dibayar: 99_000_000n,
        initialPayment: 99_000_000n,
        sisa: 0n,
        cabangId: 1,
        userId: 2,
        status: "selesai",
      },
    ],
  });
  await prisma.service.create({
    data: {
      id: 1,
      noNota: "SV-20261001-0001",
      tanggal: atLocalStart,
      pelanggan: "Repair in process",
      totalJasa: 10_000_000n,
      totalSparepart: 20_000_000n,
      labaJasa: 10_000_000n,
      labaSparepart: 4_000_000n,
      total: 30_000_000n,
      cabangId: 1,
      userId: 2,
      status: "proses",
    },
  });
  await prisma.topUp.create({
    data: {
      id: 1,
      noNota: "TU-20261001-0001",
      tanggal: atLocalStart,
      pelanggan: "Top up",
      walletId: 1,
      nominal: 10_000_000n,
      biayaAdmin: 400_000n,
      totalBayar: 10_400_000n,
      userId: 2,
      cabangId: 1,
    },
  });
  await prisma.kasMasuk.createMany({
    data: [
      { id: 1, tanggal: atLocalStart, sumber: "penjualan", referensiId: 1, nominal: 5_000_000n, keterangan: "sale", cabangId: 1, userId: 2, origin: "sale", saleId: 1 },
      { id: 2, tanggal: atLocalEnd, sumber: "manual", nominal: 2_000_000n, keterangan: "+manual", cabangId: 1, userId: 2, origin: "manual" },
      { id: 3, tanggal: atLocalStart, sumber: "topup", referensiId: 1, nominal: 10_400_000n, keterangan: "topup", cabangId: 1, userId: 2, origin: "topup", topUpId: 1 },
      { id: 4, tanggal: atLocalStart, sumber: "penjualan", referensiId: 3, nominal: 10_000_000n, keterangan: "branch two", cabangId: 2, userId: 1, origin: "sale", saleId: 3 },
    ],
  });
  await prisma.kasKeluar.create({
    data: { id: 1, tanggal: atLocalEnd, keperluan: "manual", nominal: 1_000_000n, keterangan: "@cash", cabangId: 1, userId: 2, origin: "manual" },
  });
}

beforeAll(async () => {
  vi.useFakeTimers();
  applyFullSchema(fixture.filename);
  await prisma.$connect();
});

beforeEach(async () => {
  vi.setSystemTime(new Date("2026-10-01T04:00:00.000Z"));
  clearDatabase(fixture.filename);
  process.env.APP_TIMEZONE = "Asia/Makassar";
  await seed();
});

afterAll(async () => {
  vi.useRealTimers();
  await prisma.$disconnect();
  removeDatabase(fixture.filename);
  delete process.env.APP_TIMEZONE;
});

describe("file-backed report calculations", () => {
  it("uses inclusive business dates, exact money, manual debt, in-progress service, and branch scope", async () => {
    const report = await getReport(admin, { from: localDay, to: localDay });
    expect(report.summary).toMatchObject({
      omzetSparepart: "890000.00",
      omzetJasa: "100000.00",
      omzetTopup: "104000.00",
      totalOmzet: "1094000.00",
      labaSparepart: "150000.00",
      labaJasa: "100000.00",
      labaTopup: "4000.00",
      totalLaba: "254000.00",
      modalSparepart: "740000.00",
      modalTopup: "100000.00",
      totalModal: "840000.00",
      kasMasuk: "274000.00",
      kasKeluar: "10000.00",
      saldoKas: "264000.00",
      totalPiutang: "490000.00",
    });
    expect(report.transactions.sales.map((row) => row.receipt)).toEqual([
      "PJ-20261001-0001",
      "PJ-20261001-0003",
      "PJ-20261001-0002",
    ]);
    expect(report.transactions.services[0]).toMatchObject({ status: "proses", profit: "140000.00" });
    expect(report.currentStock).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "SP-1", stock: 3, assetValue: "294000.00" }),
    ]));

    const branchReport = await getReport(cashier, { branchId: 1, from: localDay, to: localDay });
    expect(branchReport.transactions.sales).toHaveLength(2);
    expect(branchReport.summary.totalOmzet).toBe("994000.00");
    await expect(getReport({ id: 3, role: "teknisi", branchId: 1 }, { branchId: 1, from: localDay, to: localDay })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("rejects invalid intervals and returns empty reports without leaking data", async () => {
    const empty = await getReport(cashier, { branchId: 1, from: "2027-01-01", to: "2027-01-01" });
    expect(empty.summary.totalOmzet).toBe("0.00");
    expect(empty.transactions.sales).toEqual([]);
    expect(empty.currentStock).toEqual([expect.objectContaining({ code: "SP-1" })]);
    await expect(getReport(cashier, { from: "2026-02-30", to: localDay })).rejects.toThrow(/tanggal/i);
    await expect(getReport(cashier, { from: "2026-10-02", to: localDay })).rejects.toThrow(/periode/i);
    await expect(getReport({ id: 99, role: "teknisi", branchId: null }, { from: localDay, to: localDay })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("keeps dashboard metrics fresh and CSV text safe while money remains numeric", async () => {
    const dashboard = await getDashboard(admin);
    expect(dashboard.penjualanHari).toBe(3);
    expect(dashboard.serviceHari).toBe(1);
    expect(dashboard.topupHari).toBe(1);
    expect(dashboard.totalLaba).toBe("254000.00");
    expect(dashboard.refreshTimestamp).toEqual(expect.any(String));

    const report = await getReport(admin, { from: localDay, to: localDay });
    report.transactions.sales[0].profit = "-1000.00";
    const csv = renderReportCsv(report, { branchName: "=Cabang", from: localDay, to: localDay });
    expect(csv).toContain("\uFEFF");
    expect(csv).toContain("'=Cabang");
    expect(csv).toContain("'=formula");
    expect(csv).toMatch(/;Penjualan;PJ-20261001-0001;'=formula;290000\.00/);
    expect(csv).toContain(";290000.00;200000.00;-1000.00;");
    expect(csv).not.toContain(";'-1000.00;");
    expect(csv).not.toContain(";'+manual;");
    expect(csv).toContain("RINGKASAN LABA RUGI;OMZET");
  });
});
