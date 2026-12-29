import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyFullSchema,
  clearDatabase,
  removeDatabase,
} from "./domain-test-helper";
import fixture from "./report-refund-fixture.json";

const fixtureState = vi.hoisted(() => ({
  filename: process.cwd() + "\\report-refund-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".db",
}));

vi.mock("../lib/server/db", async () => {
  const { PrismaClient } = await import("../generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  return {
    prisma: new PrismaClient({
      adapter: new PrismaBetterSqlite3({ url: fixtureState.filename, timeout: 5_000 }),
    }),
  };
});

import { prisma } from "../lib/server/db";
import { getReport } from "../lib/server/reports";
import { parseMoney } from "../lib/server/money";
import type { Actor } from "../server/access";

type Fixture = typeof fixture;
const admin: Actor = { id: 1, role: "admin", branchId: null };
const targetDate = (localAt: string): Date => new Date(localAt + "+08:00");
const minor = (value: string): bigint => parseMoney(value);

function fixtureMinorSum(values: string[]): bigint {
  return values.reduce((total, value) => total + minor(value), 0n);
}

async function seedTarget(data: Fixture): Promise<void> {
  await prisma.cabang.createMany({
    data: data.branches.map((row) => ({ id: row.id, nama: row.name, namaNormalized: row.normalized, aktif: true })),
  });
  await prisma.user.createMany({
    data: data.users.map((row) => ({
      id: row.id,
      username: row.username,
      password: "fixture-only",
      namaLengkap: row.name,
      role: row.role,
      cabangId: row.branchId,
      aktif: true,
    })),
  });
  await prisma.sparepart.createMany({
    data: data.spareparts.map((row) => ({
      id: row.id,
      kode: row.code,
      kodeNormalized: row.code.toLowerCase(),
      nama: row.name,
      hargaBeli: minor(row.buyPrice),
      hargaJual: minor(row.sellPrice),
      stok: row.stock,
      cabangId: row.branchId,
    })),
  });
  await prisma.wallet.createMany({
    data: data.wallets.map((row) => ({
      id: row.id,
      nama: row.name,
      namaNormalized: row.normalized,
      stokSaldo: minor(row.stockBalance),
      biayaAdminDefault: minor(row.defaultFee),
      cabangId: row.branchId,
    })),
  });
  await prisma.penjualan.createMany({
    data: data.sales.map((row) => ({
      id: row.id,
      noNota: row.receipt,
      tanggal: targetDate(row.at),
      pelanggan: row.customer,
      total: minor(row.total),
      diskon: minor(row.discount),
      laba: minor(row.profit),
      statusPembayaran: row.paymentStatus,
      dibayar: minor(row.paid),
      sisa: minor(row.remaining),
      cabangId: row.branchId,
      userId: row.branchId === 1 ? 2 : 3,
      status: "selesai",
      initialPayment: minor(row.initialPayment),
    })),
  });
  await prisma.penjualanItem.createMany({
    data: data.sales.flatMap((sale) => sale.items.map((item) => ({
      id: item.id,
      penjualanId: sale.id,
      sparepartId: item.sparepartId,
      jumlah: item.quantity,
      hargaBeli: minor(item.buyPrice),
      hargaJual: minor(item.sellPrice),
      subtotal: minor(item.subtotal),
      laba: minor(item.profit),
    }))),
  });
  await prisma.service.createMany({
    data: data.services.map((row) => ({
      id: row.id,
      noNota: row.receipt,
      tanggal: targetDate(row.at),
      pelanggan: row.customer,
      totalJasa: minor(row.totalJasa),
      totalSparepart: minor(row.totalSparepart),
      labaJasa: minor(row.labaJasa),
      labaSparepart: minor(row.labaSparepart),
      total: minor(row.total),
      cabangId: row.branchId,
      userId: row.branchId === 1 ? 2 : 3,
      status: row.status,
    })),
  });
  await prisma.topUp.createMany({
    data: data.topUps.map((row) => ({
      id: row.id,
      noNota: row.receipt,
      tanggal: targetDate(row.at),
      pelanggan: row.customer,
      walletId: row.walletId,
      nominal: minor(row.nominal),
      biayaAdmin: minor(row.adminFee),
      totalBayar: minor(row.totalPaid),
      userId: row.branchId === 1 ? 2 : 3,
      cabangId: row.branchId,
    })),
  });
  await prisma.retur.createMany({
    data: data.returns.map((row) => ({
      id: row.id,
      noRetur: row.receipt,
      tanggal: targetDate(row.at),
      tipe: row.type,
      referensiId: row.referenceId,
      referensiTipe: row.referenceType,
      sparepartId: row.sparepartId,
      jumlah: row.quantity,
      nominal: minor(row.amount),
      keterangan: row.note,
      cabangId: row.branchId,
      userId: row.branchId === 1 ? 2 : 3,
    })),
  });
  await prisma.kasMasuk.createMany({
    data: data.cashIn.map((row) => ({
      id: row.id,
      tanggal: targetDate(row.at),
      sumber: row.source,
      referensiId: row.referenceId,
      nominal: minor(row.amount),
      keterangan: row.note,
      cabangId: row.branchId,
      userId: row.branchId === 1 ? 2 : 3,
      origin: row.origin,
      saleId: row.saleId,
      serviceId: row.serviceId,
      topUpId: row.topUpId,
    })),
  });
  await prisma.kasKeluar.createMany({
    data: data.cashOut.map((row) => ({
      id: row.id,
      tanggal: targetDate(row.at),
      keperluan: row.source,
      nominal: minor(row.amount),
      keterangan: row.note,
      cabangId: row.branchId,
      userId: row.branchId === 1 ? 2 : 3,
      origin: row.origin,
      returnId: row.returnId,
    })),
  });
}

describe("report refund accounting", () => {
  beforeAll(async () => {
    applyFullSchema(fixtureState.filename);
    await prisma.$connect();
  });

  beforeEach(async () => {
    clearDatabase(fixtureState.filename);
    process.env.APP_TIMEZONE = fixture.timezone;
    await seedTarget(fixture);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    removeDatabase(fixtureState.filename);
    delete process.env.APP_TIMEZONE;
  });

  it("includes the return refund in cash-out only", async () => {
    const report = await getReport(admin, { branchId: 1, ...fixture.periods.daily });
    const returnRecord = fixture.returns[0];
    const returnCashOut = report.transactions.cashOut.find((row) => row.source === "retur");
    expect(returnCashOut).toMatchObject({ amount: returnRecord.amount });

    const branchOneSales = fixture.sales.filter((row) => row.branchId === 1 && row.at.startsWith("2026-10-01"));
    const branchOneServices = fixture.services.filter((row) => row.branchId === 1 && row.at.startsWith("2026-10-01"));
    const branchOneTopUps = fixture.topUps.filter((row) => row.branchId === 1 && row.at.startsWith("2026-10-01"));
    expect(minor(report.summary.omzetSparepart)).toBe(
      fixtureMinorSum(branchOneSales.map((row) => row.total)) + fixtureMinorSum(branchOneServices.map((row) => row.totalSparepart)),
    );
    expect(minor(report.summary.labaSparepart)).toBe(
      fixtureMinorSum(branchOneSales.map((row) => row.profit)) + fixtureMinorSum(branchOneServices.map((row) => row.labaSparepart)),
    );
    expect(minor(report.summary.kasKeluar)).toBe(fixtureMinorSum(
      fixture.cashOut.filter((row) => row.branchId === 1 && row.at.startsWith("2026-10-01")).map((row) => row.amount),
    ));
    expect(report.transactions.sales.some((row) => row.receipt === returnRecord.receipt)).toBe(false);
    expect(branchOneTopUps[0].nominal).not.toBe(branchOneTopUps[0].totalPaid);
  });
});
