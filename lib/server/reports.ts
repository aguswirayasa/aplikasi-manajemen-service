import { APP_NAME } from "../brand";
import { formatMoney } from "./money";
import { prisma } from "./db";
import { readScope, requireRole, type Actor } from "../../server/access";

export type ReportOptions = { branchId?: number; from: string; to: string };
export type ReportTransactionRow = {
  id: number; date: string | null; receipt: string; customer: string;
  revenue: string; capital: string; profit: string; branchName: string; status?: string;
};
export type ReportCashRow = {
  id: number; date: string | null; source: string; description: string; amount: string; branchName: string;
};
export type ReportStockRow = {
  id: number; code: string; name: string; stock: number; buyPrice: string; assetValue: string; branchName: string;
};
export type ReportSummary = {
  omzetSparepart: string; omzetJasa: string; omzetTopup: string; totalOmzet: string;
  labaSparepart: string; labaJasa: string; labaTopup: string; totalLaba: string;
  modalSparepart: string; modalJasa: string; modalTopup: string; totalModal: string;
  kasMasuk: string; kasKeluar: string; saldoKas: string; totalPiutang: string; currentStockValue: string;
};
export type Report = {
  summary: ReportSummary;
  transactions: {
    sales: ReportTransactionRow[]; services: ReportTransactionRow[]; topUps: ReportTransactionRow[];
    cashIn: ReportCashRow[]; cashOut: ReportCashRow[];
  };
  currentStock: ReportStockRow[];
};

const sum = (values: bigint[]): bigint => values.reduce((total, value) => total + value, 0n);
const iso = (value: Date | null): string | null => value?.toISOString() ?? null;

function parseDate(value: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error("Tanggal laporan tidak valid");
  const result: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(result[0], result[1] - 1, result[2]));
  if (date.getUTCFullYear() !== result[0] || date.getUTCMonth() !== result[1] - 1 || date.getUTCDate() !== result[2]) {
    throw new Error("Tanggal laporan tidak valid");
  }
  return result;
}

/** Instant at which the given business date (plus `offset` days) starts in APP_TIMEZONE. */
export function businessDayStart(value: string, offset: number): Date {
  const [year, month, day] = parseDate(value);
  const target = Date.UTC(year, month - 1, day + offset);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: process.env.APP_TIMEZONE?.trim() || "Asia/Makassar",
    calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  let instant = target;
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
      const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - local;
      instant += correction;
      if (correction === 0) break;
    }
  } catch {
    throw new Error("APP_TIMEZONE tidak valid");
  }
  return new Date(instant);
}

export function currentBusinessDate(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.APP_TIMEZONE?.trim() || "Asia/Makassar",
    calendar: "gregory", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date()).map((part) => [part.type, part.value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}

export async function getReport(actor: Actor, options: ReportOptions): Promise<Report> {
  requireRole(actor, ["admin"]);
  const scope = readScope(actor, options.branchId);
  const branch = scope.branchId === null ? {} : { cabangId: scope.branchId };
  const tanggal = { gte: businessDayStart(options.from, 0), lt: businessDayStart(options.to, 1) };
  if (tanggal.gte >= tanggal.lt) throw new Error("Periode laporan tidak valid");

  const [sales, services, topUps, cashIn, cashOut, stock] = await Promise.all([
    prisma.penjualan.findMany({
      where: { ...branch, tanggal },
      orderBy: [{ tanggal: "asc" }, { id: "asc" }],
      select: {
        id: true, tanggal: true, noNota: true, pelanggan: true, total: true, laba: true, sisa: true,
        cabang: { select: { nama: true } },
      },
    }),
    prisma.service.findMany({
      where: { ...branch, tanggal },
      orderBy: [{ tanggal: "asc" }, { id: "asc" }],
      select: {
        id: true, tanggal: true, noNota: true, pelanggan: true, total: true, totalJasa: true,
        totalSparepart: true, labaJasa: true, labaSparepart: true, status: true,
        cabang: { select: { nama: true } },
      },
    }),
    prisma.topUp.findMany({
      where: { ...branch, tanggal },
      orderBy: [{ tanggal: "asc" }, { id: "asc" }],
      select: {
        id: true, tanggal: true, noNota: true, pelanggan: true, totalBayar: true, biayaAdmin: true,
        cabang: { select: { nama: true } },
      },
    }),
    prisma.kasMasuk.findMany({
      where: { ...branch, tanggal },
      orderBy: [{ tanggal: "asc" }, { id: "asc" }],
      select: {
        id: true, tanggal: true, sumber: true, keterangan: true, nominal: true,
        cabang: { select: { nama: true } },
      },
    }),
    prisma.kasKeluar.findMany({
      where: { ...branch, tanggal },
      orderBy: [{ tanggal: "asc" }, { id: "asc" }],
      select: {
        id: true, tanggal: true, keperluan: true, keterangan: true, nominal: true,
        cabang: { select: { nama: true } },
      },
    }),
    prisma.sparepart.findMany({
      where: branch,
      orderBy: [{ cabangId: "asc" }, { kode: "asc" }],
      select: {
        id: true, kode: true, nama: true, stok: true, hargaBeli: true,
        cabang: { select: { nama: true } },
      },
    }),
  ]);

  const omzetSparepart = sum(sales.map((row) => row.total)) + sum(services.map((row) => row.totalSparepart));
  const omzetJasa = sum(services.map((row) => row.totalJasa));
  const omzetTopup = sum(topUps.map((row) => row.totalBayar));
  const labaSparepart = sum(sales.map((row) => row.laba)) + sum(services.map((row) => row.labaSparepart));
  const labaJasa = sum(services.map((row) => row.labaJasa));
  const labaTopup = sum(topUps.map((row) => row.biayaAdmin));
  const modalSparepart = omzetSparepart - labaSparepart;
  const modalTopup = omzetTopup - labaTopup;
  const kasMasuk = sum(cashIn.map((row) => row.nominal));
  const kasKeluar = sum(cashOut.map((row) => row.nominal));
  const currentStockValue = sum(stock.map((row) => row.hargaBeli * BigInt(row.stok)));

  return {
    summary: {
      omzetSparepart: formatMoney(omzetSparepart),
      omzetJasa: formatMoney(omzetJasa),
      omzetTopup: formatMoney(omzetTopup),
      totalOmzet: formatMoney(omzetSparepart + omzetJasa + omzetTopup),
      labaSparepart: formatMoney(labaSparepart),
      labaJasa: formatMoney(labaJasa),
      labaTopup: formatMoney(labaTopup),
      totalLaba: formatMoney(labaSparepart + labaJasa + labaTopup),
      modalSparepart: formatMoney(modalSparepart),
      modalJasa: "0.00",
      modalTopup: formatMoney(modalTopup),
      totalModal: formatMoney(modalSparepart + modalTopup),
      kasMasuk: formatMoney(kasMasuk),
      kasKeluar: formatMoney(kasKeluar),
      saldoKas: formatMoney(kasMasuk - kasKeluar),
      totalPiutang: formatMoney(sum(sales.map((row) => row.sisa))),
      currentStockValue: formatMoney(currentStockValue),
    },
    transactions: {
      sales: sales.map((row) => ({
        id: row.id, date: iso(row.tanggal), receipt: row.noNota, customer: row.pelanggan ?? "Umum",
        revenue: formatMoney(row.total), capital: formatMoney(row.total - row.laba),
        profit: formatMoney(row.laba), branchName: row.cabang.nama,
      })),
      services: services.map((row) => ({
        id: row.id, date: iso(row.tanggal), receipt: row.noNota, customer: row.pelanggan,
        revenue: formatMoney(row.total), capital: formatMoney(row.totalSparepart - row.labaSparepart),
        profit: formatMoney(row.labaJasa + row.labaSparepart), branchName: row.cabang.nama, status: row.status,
      })),
      topUps: topUps.map((row) => ({
        id: row.id, date: iso(row.tanggal), receipt: row.noNota, customer: row.pelanggan ?? "Umum",
        revenue: formatMoney(row.totalBayar), capital: formatMoney(row.totalBayar - row.biayaAdmin),
        profit: formatMoney(row.biayaAdmin), branchName: row.cabang.nama,
      })),
      cashIn: cashIn.map((row) => ({
        id: row.id, date: iso(row.tanggal), source: row.sumber, description: row.keterangan ?? "",
        amount: formatMoney(row.nominal), branchName: row.cabang.nama,
      })),
      cashOut: cashOut.map((row) => ({
        id: row.id, date: iso(row.tanggal), source: row.keperluan, description: row.keterangan ?? "",
        amount: formatMoney(row.nominal), branchName: row.cabang.nama,
      })),
    },
    currentStock: stock.map((row) => ({
      id: row.id, code: row.kode, name: row.nama, stock: row.stok,
      buyPrice: formatMoney(row.hargaBeli), assetValue: formatMoney(row.hargaBeli * BigInt(row.stok)),
      branchName: row.cabang.nama,
    })),
  };
}

export async function getDashboard(actor: Actor, options: { branchId?: number } = {}) {
  const businessDay = currentBusinessDate();
  const report = await getReport(actor, { branchId: options.branchId, from: businessDay, to: businessDay });
  const scope = readScope(actor, options.branchId);
  const outstanding = await prisma.penjualan.aggregate({
    where: {
      ...(scope.branchId === null ? {} : { cabangId: scope.branchId }),
      statusPembayaran: "kasbon",
      sisa: { gt: 0n },
    },
    _sum: { sisa: true },
  });
  return {
    penjualanHari: report.transactions.sales.length,
    serviceHari: report.transactions.services.length,
    topupHari: report.transactions.topUps.length,
    totalLaba: report.summary.totalLaba,
    kasMasuk: report.summary.kasMasuk,
    kasKeluar: report.summary.kasKeluar,
    saldoKas: report.summary.saldoKas,
    totalPiutang: formatMoney(outstanding._sum.sisa ?? 0n),
    refreshTimestamp: new Date().toISOString(),
  };
}

function csvCell(value: unknown, numeric = false): string {
  let text = String(value ?? "");
  if (!numeric && /^[=+\-@]/.test(text)) text = "'" + text;
  return /[;"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

const csvRow = (values: Array<string | number>, numericColumns: number[] = []): string =>
  values.map((value, index) => csvCell(value, numericColumns.includes(index))).join(";");

export function renderReportCsv(
  report: Report,
  meta: { branchName: string; from: string; to: string; generatedAt?: Date },
): string {
  const rows = [
    csvRow([`LAPORAN KEUANGAN - ${APP_NAME.toUpperCase()}`]),
    csvRow(["Cabang", meta.branchName]),
    csvRow(["Periode", meta.from + " - " + meta.to]),
    csvRow(["Tgl Cetak", (meta.generatedAt ?? new Date()).toISOString()]),
    "",
    csvRow(["RINGKASAN LABA RUGI", "OMZET", "MODAL (HPP)", "LABA TERSIMPAN"]),
    csvRow(["Penjualan Sparepart", report.summary.omzetSparepart, report.summary.modalSparepart, report.summary.labaSparepart], [1, 2, 3]),
    csvRow(["Jasa Service", report.summary.omzetJasa, report.summary.modalJasa, report.summary.labaJasa], [1, 2, 3]),
    csvRow(["Top Up & Pulsa", report.summary.omzetTopup, report.summary.modalTopup, report.summary.labaTopup], [1, 2, 3]),
    csvRow(["TOTAL KESELURUHAN", report.summary.totalOmzet, report.summary.totalModal, report.summary.totalLaba], [1, 2, 3]),
    "",
    csvRow(["RINGKASAN ARUS KAS", "NOMINAL"]),
    csvRow(["Total Kas Masuk", report.summary.kasMasuk], [1]),
    csvRow(["Total Kas Keluar", report.summary.kasKeluar], [1]),
    csvRow(["SALDO KAS BERSIH", report.summary.saldoKas], [1]),
    "",
    csvRow(["RINCIAN TRANSAKSI PENJUALAN, SERVICE & TOP UP"]),
    csvRow(["Tanggal", "Tipe", "No Nota", "Pelanggan/Keterangan", "Total Omzet", "Modal (HPP)", "Total Laba", "Cabang"]),
  ];
  const transactions: Array<[string, ReportTransactionRow]> = [
    ...report.transactions.sales.map((row): [string, ReportTransactionRow] => ["Penjualan", row]),
    ...report.transactions.services.map((row): [string, ReportTransactionRow] => ["Service", row]),
    ...report.transactions.topUps.map((row): [string, ReportTransactionRow] => ["Top Up", row]),
  ].sort((a, b) => (a[1].date ?? "").localeCompare(b[1].date ?? "") || a[1].id - b[1].id);
  if (!transactions.length) {
    rows.push(csvRow(["-", "Tidak ada transaksi", "-", "-", "0.00", "0.00", "0.00", "-"], [4, 5, 6]));
  }
  for (const [type, row] of transactions) {
    rows.push(csvRow([row.date ?? "-", type, row.receipt, row.customer, row.revenue, row.capital, row.profit, row.branchName], [4, 5, 6]));
  }
  rows.push(
    "",
    csvRow(["VALUASI ASET STOK SPAREPART SAAT INI"]),
    csvRow(["Kode", "Nama Sparepart", "Stok Sisa", "Harga Modal Satuan", "Total Nilai Aset", "Cabang"]),
  );
  for (const row of report.currentStock) {
    rows.push(csvRow([row.code, row.name, row.stock, row.buyPrice, row.assetValue, row.branchName], [2, 3, 4]));
  }
  rows.push(csvRow(["", "", "", "TOTAL VALUASI SAAT INI", report.summary.currentStockValue, ""], [4]));
  return "\uFEFF" + rows.join("\n") + "\n";
}
