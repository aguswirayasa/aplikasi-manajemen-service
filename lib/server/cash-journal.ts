import { prisma } from "./db";
import { formatMoney } from "./money";
import { businessDayStart } from "./reports";
import { readScope, requireRole, type Actor } from "../../server/access";

export type CashJournalOptions = { branchId?: number; from: string; to: string };
export type CashJournalRow = {
  key: string; date: string | null; item: string; source: string;
  debit: string | null; credit: string | null; balance: string; branchName: string;
};
export type CashJournal = {
  openingBalance: string; totalDebit: string; totalCredit: string; closingBalance: string;
  rows: CashJournalRow[];
};

const CASH_IN_SOURCES: Record<string, string> = {
  penjualan: "Penjualan",
  service: "Service",
  topup: "Top up",
  piutang: "Pembayaran piutang",
  wallet_adjustment: "Koreksi wallet",
  manual: "Kas masuk manual",
};

/** Cash ledger built from kas masuk (debit) and kas keluar (kredit), oldest first, with a running balance. */
export async function getCashJournal(actor: Actor, options: CashJournalOptions): Promise<CashJournal> {
  requireRole(actor, ["admin"]);
  const scope = readScope(actor, options.branchId);
  const branch = scope.branchId === null ? {} : { cabangId: scope.branchId };
  const start = businessDayStart(options.from, 0);
  const end = businessDayStart(options.to, 1);
  if (start >= end) throw new Error("Periode jurnal kas tidak valid");

  const period = { ...branch, tanggal: { gte: start, lt: end } };
  // Undated legacy rows cannot be placed in a period, so they count towards the opening balance.
  const before = { ...branch, OR: [{ tanggal: { lt: start } }, { tanggal: null }] };
  const [cashIn, cashOut, openingIn, openingOut] = await prisma.$transaction([
    prisma.kasMasuk.findMany({
      where: period,
      select: { id: true, tanggal: true, sumber: true, keterangan: true, nominal: true, cabang: { select: { nama: true } } },
    }),
    prisma.kasKeluar.findMany({
      where: period,
      select: { id: true, tanggal: true, keperluan: true, keterangan: true, nominal: true, cabang: { select: { nama: true } } },
    }),
    prisma.kasMasuk.aggregate({ where: before, _sum: { nominal: true } }),
    prisma.kasKeluar.aggregate({ where: before, _sum: { nominal: true } }),
  ]);

  const entries = [
    ...cashIn.map((row) => ({ ...row, direction: "in" as const, source: CASH_IN_SOURCES[row.sumber] ?? row.sumber })),
    ...cashOut.map((row) => ({ ...row, direction: "out" as const, source: row.keperluan === "manual" ? "Kas keluar manual" : row.keperluan })),
  ].sort((left, right) =>
    (left.tanggal?.getTime() ?? 0) - (right.tanggal?.getTime() ?? 0)
    || left.direction.localeCompare(right.direction)
    || left.id - right.id);

  const opening = (openingIn._sum.nominal ?? 0n) - (openingOut._sum.nominal ?? 0n);
  let balance = opening;
  let totalDebit = 0n;
  let totalCredit = 0n;
  const rows = entries.map((entry): CashJournalRow => {
    const debit = entry.direction === "in";
    if (debit) totalDebit += entry.nominal;
    else totalCredit += entry.nominal;
    balance += debit ? entry.nominal : -entry.nominal;
    return {
      key: entry.direction + "-" + entry.id,
      date: entry.tanggal?.toISOString() ?? null,
      item: entry.keterangan || entry.source,
      source: entry.source,
      debit: debit ? formatMoney(entry.nominal) : null,
      credit: debit ? null : formatMoney(entry.nominal),
      balance: formatMoney(balance),
      branchName: entry.cabang.nama,
    };
  });

  return {
    openingBalance: formatMoney(opening),
    totalDebit: formatMoney(totalDebit),
    totalCredit: formatMoney(totalCredit),
    closingBalance: formatMoney(balance),
    rows,
  };
}
