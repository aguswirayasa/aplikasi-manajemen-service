import { conflict, positiveId, type Tx } from "./operations";

const PREFIXES = new Set(["PJ", "SV", "TU", "RT"]);
const MAX_SEQUENCE = 2_147_483_647;

function dateText(value?: string | Date): string {
  if (typeof value === "string") {
    const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(value.trim());
    if (match) return `${match[1]}${match[2]}${match[3]}`;
  }
  const date = value instanceof Date ? value : new Date();
  if (Number.isNaN(date.getTime())) conflict("Tanggal transaksi tidak valid");
  const timeZone = process.env.APP_TIMEZONE?.trim() || "Asia/Makassar";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}${values.month}${values.day}`;
  } catch {
    return date.toISOString().slice(0, 10).replaceAll("-", "");
  }
}

function parseSuffix(value: string, prefix: string, businessDate: string): number {
  const match = new RegExp(`^${prefix}-${businessDate}-(\\d+)$`).exec(value);
  if (!match) return 0;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= MAX_SEQUENCE ? parsed : 0;
}

export async function allocateNota(tx: Tx, branchId: number, prefix: string, businessDate?: string | Date): Promise<string> {
  positiveId(branchId, "Cabang");
  const normalizedPrefix = prefix.trim().toUpperCase();
  if (!PREFIXES.has(normalizedPrefix)) conflict("Prefix nota tidak valid");
  const date = dateText(businessDate);
  const identity = { branchId_prefix_businessDate: { branchId, prefix: normalizedPrefix, businessDate: date } };
  const current = await tx.notaSequence.findUnique({ where: identity, select: { value: true } });
  let value: number;
  if (current) {
    if (current.value >= MAX_SEQUENCE) conflict("Nomor nota sudah mencapai batas");
    const next = await tx.notaSequence.update({ where: identity, data: { value: { increment: 1 } }, select: { value: true } });
    value = next.value;
  } else {
    const model = normalizedPrefix === "PJ" ? "penjualan" : normalizedPrefix === "SV" ? "service" : normalizedPrefix === "TU" ? "top_up" : "retur";
    const rows = model === "penjualan"
      ? await tx.penjualan.findMany({ where: { cabangId: branchId, noNota: { startsWith: `${normalizedPrefix}-${date}-` } }, select: { noNota: true } })
      : model === "service"
        ? await tx.service.findMany({ where: { cabangId: branchId, noNota: { startsWith: `${normalizedPrefix}-${date}-` } }, select: { noNota: true } })
        : model === "top_up"
          ? await tx.topUp.findMany({ where: { cabangId: branchId, noNota: { startsWith: `${normalizedPrefix}-${date}-` } }, select: { noNota: true } })
          : await tx.retur.findMany({ where: { cabangId: branchId, noRetur: { startsWith: `${normalizedPrefix}-${date}-` } }, select: { noRetur: true } });
    const historicalMax = rows.reduce((max, row) => {
      const reference = "noRetur" in row ? row.noRetur : row.noNota;
      return Math.max(max, parseSuffix(reference, normalizedPrefix, date));
    }, 0);
    if (historicalMax >= MAX_SEQUENCE) conflict("Nomor nota sudah mencapai batas");
    try {
      const created = await tx.notaSequence.create({ data: { branchId, prefix: normalizedPrefix, businessDate: date, value: historicalMax + 1 }, select: { value: true } });
      value = created.value;
    } catch (error) {
      // Concurrent creators are retried by runOperation as a whole transaction.
      throw error;
    }
  }
  return `${normalizedPrefix}-${date}-${String(value).padStart(4, "0")}`;
}

export function receiptDate(value?: string | Date): string {
  return dateText(value);
}

