import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { parseLegacyMoney } from "./money";

export const LEGACY_TABLES = [
  "cabang",
  "user",
  "pelanggan",
  "sparepart",
  "jasa_service",
  "wallet",
  "penjualan",
  "penjualan_item",
  "pembayaran_piutang",
  "service",
  "service_sparepart",
  "service_jasa",
  "kas_masuk",
  "kas_keluar",
  "retur",
  "top_up",
] as const;

export type LegacyTable = (typeof LEGACY_TABLES)[number];

const MONEY_COLUMNS: Record<string, readonly string[]> = {
  jasa_service: ["harga"],
  wallet: ["stok_saldo", "biaya_admin_default"],
  sparepart: ["harga_beli", "harga_jual"],
  penjualan: ["total", "diskon", "laba", "dibayar", "sisa"],
  penjualan_item: ["harga_beli", "harga_jual", "subtotal", "laba"],
  pembayaran_piutang: ["nominal"],
  service: ["total_jasa", "total_sparepart", "laba_jasa", "laba_sparepart", "total"],
  service_sparepart: ["harga_beli", "harga_jual", "subtotal", "laba"],
  service_jasa: ["harga"],
  kas_masuk: ["nominal"],
  kas_keluar: ["nominal"],
  retur: ["nominal"],
  top_up: ["nominal", "biaya_admin", "total_bayar"],
};

const ENUM_COLUMNS: Record<string, readonly string[]> = {
  user: ["role"],
  penjualan: ["status", "status_pembayaran"],
  service: ["status"],
  retur: ["tipe", "referensi_tipe"],
  kas_masuk: ["sumber"],
};

const TIMESTAMP_COLUMNS: Record<string, readonly string[]> = {
  cabang: ["created_at"],
  user: ["created_at"],
  pelanggan: ["created_at"],
  sparepart: ["created_at"],
  jasa_service: ["created_at"],
  penjualan: ["tanggal"],
  pembayaran_piutang: ["tanggal"],
  service: ["tanggal"],
  kas_masuk: ["tanggal"],
  kas_keluar: ["tanggal"],
  retur: ["tanggal"],
  top_up: ["tanggal"],
};

const LEGACY_FOREIGN_KEYS = [
  ["user", "cabang_id", "cabang"],
  ["pelanggan", "cabang_id", "cabang"],
  ["sparepart", "cabang_id", "cabang"],
  ["wallet", "cabang_id", "cabang"],
  ["penjualan", "cabang_id", "cabang"],
  ["penjualan", "user_id", "user"],
  ["penjualan_item", "penjualan_id", "penjualan"],
  ["penjualan_item", "sparepart_id", "sparepart"],
  ["pembayaran_piutang", "penjualan_id", "penjualan"],
  ["pembayaran_piutang", "user_id", "user"],
  ["service", "teknisi_id", "user"],
  ["service", "cabang_id", "cabang"],
  ["service", "user_id", "user"],
  ["service_sparepart", "service_id", "service"],
  ["service_sparepart", "sparepart_id", "sparepart"],
  ["service_jasa", "service_id", "service"],
  ["service_jasa", "jasa_id", "jasa_service"],
  ["kas_masuk", "cabang_id", "cabang"],
  ["kas_masuk", "user_id", "user"],
  ["kas_keluar", "cabang_id", "cabang"],
  ["kas_keluar", "user_id", "user"],
  ["retur", "sparepart_id", "sparepart"],
  ["retur", "cabang_id", "cabang"],
  ["retur", "user_id", "user"],
  ["top_up", "wallet_id", "wallet"],
  ["top_up", "user_id", "user"],
  ["top_up", "cabang_id", "cabang"],
] as const;

export type ForeignKeyViolation = {
  table: string;
  rowid: number;
  parent: string;
  fkid: number;
};

export type LegacyInspection = {
  sourcePath: string;
  sourceSha256: string;
  tables: Array<{ name: string; sql: string | null }>;
  rowCounts: Record<string, number>;
  enumDistributions: Record<string, Record<string, Record<string, number>>>;
  hashFormatCounts: Record<string, number>;
  duplicateIdentifiers: Record<string, { groups: number; rows: number }>;
  foreignKeyViolations: ForeignKeyViolation[];
  branchlessTechnicianIds: number[];
  cashLinkAmbiguities: Array<{ source: string; referenceId: number; rows: number }>;
  fractionalMoneyColumns: Array<{ table: string; column: string; rows: number }>;
  timestampFormats: Record<string, Record<string, Record<string, number>>>;
  actualLegacyTimezone: string | null;
};

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function normalizeIdentifier(value: unknown): string {
  return String(value ?? "").trim().toLocaleLowerCase("en-US");
}

function hashFormat(value: unknown): string {
  const text = String(value ?? "");
  if (/^\$2[aby]?\$/i.test(text) || /^bcrypt(?:$|[-_:])/i.test(text)) return "bcrypt";
  if (/^pbkdf2:/i.test(text)) return "pbkdf2";
  if (/^scrypt:/i.test(text)) return "scrypt";
  return "unknown";
}

function fractional(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  try {
    const minor = parseLegacyMoney(typeof value === "number" ? value : String(value), {
      allowNegative: true,
    });
    const wholeRupiah = minor % 100n === 0n;
    return !wholeRupiah;
  } catch {
    return false;
  }
}

function timestampFormat(value: unknown): string {
  if (value === null || value === undefined || value === "") return "null";
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return "numeric";
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return "date";
  if (/Z$|[+-]\d{2}:?\d{2}$/.test(text)) return "offset";
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text)) return "local";
  return "other";
}

function groupDuplicateIdentifiers(
  db: Database.Database,
  table: string,
  branchColumn: string | null,
  identifierColumn: string,
): { groups: number; rows: number } {
  const rows = db.prepare(`SELECT ${branchColumn ? `${quoteIdentifier(branchColumn)}, ` : ""}${quoteIdentifier(identifierColumn)} FROM ${quoteIdentifier(table)}`).all() as Array<Record<string, unknown>>;
  const groups = new Map<string, number>();
  for (const row of rows) {
    const branch = branchColumn ? String(row[branchColumn] ?? "") : "";
    const key = `${branch}\u0000${normalizeIdentifier(row[identifierColumn])}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const duplicates = [...groups.values()].filter((count) => count > 1);
  return {
    groups: duplicates.length,
    rows: duplicates.reduce((total, count) => total + count, 0),
  };
}

function recordEnumDistributions(
  db: Database.Database,
): Record<string, Record<string, Record<string, number>>> {
  const result: Record<string, Record<string, Record<string, number>>> = {};
  for (const [table, columns] of Object.entries(ENUM_COLUMNS)) {
    result[table] = {};
    for (const column of columns) {
      const values = db.prepare(`SELECT ${quoteIdentifier(column)} AS value, count(*) AS count FROM ${quoteIdentifier(table)} GROUP BY ${quoteIdentifier(column)} ORDER BY value`).all() as Array<{ value: unknown; count: number }>;
      result[table][column] = Object.fromEntries(values.filter((row) => row.value !== null).map((row) => [String(row.value), Number(row.count)]));
    }
  }
  return result;
}

function inspectHashFormats(db: Database.Database): Record<string, number> {
  const counts: Record<string, number> = {};
  const rows = db.prepare("SELECT password FROM user").all() as Array<{ password: unknown }>;
  for (const row of rows) {
    const kind = hashFormat(row.password);
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

function inspectForeignKeyViolations(db: Database.Database): ForeignKeyViolation[] {
  const declared = db.prepare("PRAGMA foreign_key_check").all() as ForeignKeyViolation[];
  const found = new Map(declared.map((violation) => [`${violation.table}:${violation.rowid}:${violation.parent}`, violation]));

  for (const [table, column, parent] of LEGACY_FOREIGN_KEYS) {
    const sql = `SELECT rowid AS rowid FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${quoteIdentifier(parent)} WHERE ${quoteIdentifier(parent)}.id = ${quoteIdentifier(table)}.${quoteIdentifier(column)}) ORDER BY rowid`;
    const rows = db.prepare(sql).all() as Array<{ rowid: number }>;
    for (const row of rows) {
      const key = `${table}:${row.rowid}:${parent}`;
      if (!found.has(key)) found.set(key, { table, rowid: Number(row.rowid), parent, fkid: 0 });
    }
  }

  return [...found.values()].sort((left, right) => left.table.localeCompare(right.table) || left.rowid - right.rowid || left.parent.localeCompare(right.parent));
}

const ZERO_DEFAULT_MONEY = new Set([
  "penjualan.total",
  "penjualan.diskon",
  "penjualan.laba",
  "penjualan.dibayar",
  "penjualan.sisa",
  "service.total_jasa",
  "service.total_sparepart",
  "service.laba_jasa",
  "service.laba_sparepart",
  "service.total",
  "top_up.biaya_admin",
]);

type MoneyRow = Record<string, unknown>;

function convertedLegacyValue(table: string, column: string, value: unknown): bigint | null {
  if (value === null || value === undefined) {
    return ZERO_DEFAULT_MONEY.has(`${table}.${column}`) ? 0n : null;
  }
  if (typeof value !== "string" && typeof value !== "number") {
    throw new TypeError(`${table}.${column} is not a legacy decimal value`);
  }
  return parseLegacyMoney(value, {
    allowNegative: true,
    field: `${table}.${column}`,
  });
}

function assertConvertedValue(
  table: string,
  column: string,
  expected: bigint | null,
  actual: unknown,
): void {
  if (expected === null) {
    if (actual !== null) {
      throw new Error(`Converted ${table}.${column} expected NULL but received a value`);
    }
    return;
  }
  if (typeof actual !== "bigint" || actual !== expected) {
    throw new Error(
      `Converted ${table}.${column} does not match exact legacy money (${String(expected)} != ${String(actual)})`,
    );
  }
}

/**
 * Verify the target side of a populated legacy migration before accepting it.
 *
 * SQLite's REAL arithmetic is not an exact decimal conversion, so the target
 * SQL migration may only be treated as a provisional rebuild. This gate reads
 * every legacy money column, converts it with the exact decimal parser, and
 * compares the resulting signed 64-bit value with the INTEGER target. Any
 * rounding drift, overflow, dropped row, or unexpected NULL fails closed.
 */
export function verifyConvertedMoney(sourcePath: string, targetPath: string): void {
  const source = new Database(resolve(sourcePath), { readonly: true, fileMustExist: true });
  let target: Database.Database | null = null;
  try {
    target = new Database(resolve(targetPath), { readonly: true, fileMustExist: true });
    source.defaultSafeIntegers(true);
    target.defaultSafeIntegers(true);

    for (const [table, columns] of Object.entries(MONEY_COLUMNS)) {
      const projection = ["id", ...columns].map(quoteIdentifier).join(", ");
      const sourceRows = source.prepare(`SELECT ${projection} FROM ${quoteIdentifier(table)} ORDER BY id`).all() as MoneyRow[];
      const targetRows = target.prepare(`SELECT ${projection} FROM ${quoteIdentifier(table)} ORDER BY id`).all() as MoneyRow[];
      const targetById = new Map(targetRows.map((row) => [String(row.id), row]));

      if (sourceRows.length !== targetRows.length) {
        throw new Error(`Converted ${table} row count differs from the legacy source`);
      }
      for (const sourceRow of sourceRows) {
        const targetRow = targetById.get(String(sourceRow.id));
        if (!targetRow) throw new Error(`Converted ${table} row ${String(sourceRow.id)} is missing`);
        for (const column of columns) {
          assertConvertedValue(table, column, convertedLegacyValue(table, column, sourceRow[column]), targetRow[column]);
        }
      }
    }

    const paymentTotals = new Map<string, bigint>();
    const sourcePayments = source.prepare("SELECT penjualan_id, nominal FROM pembayaran_piutang").all() as Array<{ penjualan_id: unknown; nominal: unknown }>;
    for (const payment of sourcePayments) {
      const converted = convertedLegacyValue("pembayaran_piutang", "nominal", payment.nominal);
      if (converted === null) throw new Error("Converted pembayaran_piutang.nominal unexpectedly became NULL");
      const key = String(payment.penjualan_id);
      paymentTotals.set(key, (paymentTotals.get(key) ?? 0n) + converted);
    }
    const sourceSales = source.prepare("SELECT id, dibayar FROM penjualan").all() as MoneyRow[];
    const targetSales = target.prepare("SELECT id, initial_payment FROM penjualan").all() as MoneyRow[];
    const targetSalesById = new Map(targetSales.map((row) => [String(row.id), row]));
    for (const sale of sourceSales) {
      const targetSale = targetSalesById.get(String(sale.id));
      if (!targetSale) throw new Error(`Converted penjualan row ${String(sale.id)} is missing`);
      const paid = convertedLegacyValue("penjualan", "dibayar", sale.dibayar) ?? 0n;
      const expectedInitialPayment = paid - (paymentTotals.get(String(sale.id)) ?? 0n);
      assertConvertedValue("penjualan", "initial_payment", expectedInitialPayment, targetSale.initial_payment);
    }
  } finally {
    target?.close();
    source.close();
  }
}

export function inspectLegacy(sourcePath: string): LegacyInspection {
  const absolutePath = resolve(sourcePath);
  const db = new Database(absolutePath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("foreign_keys = ON");
    const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string; sql: string | null }>;
    const rowCounts: Record<string, number> = {};
    for (const table of tables) {
      const row = db.prepare(`SELECT count(*) AS count FROM ${quoteIdentifier(table.name)}`).get() as { count?: number } | undefined;
      rowCounts[table.name] = Number(row?.count ?? 0);
    }

    const duplicateIdentifiers: Record<string, { groups: number; rows: number }> = {
      branch: groupDuplicateIdentifiers(db, "cabang", null, "nama"),
      wallet: groupDuplicateIdentifiers(db, "wallet", "cabang_id", "nama"),
      sparepart: groupDuplicateIdentifiers(db, "sparepart", "cabang_id", "kode"),
    };
    const fractionalMoneyColumns: Array<{ table: string; column: string; rows: number }> = [];
    for (const [table, columns] of Object.entries(MONEY_COLUMNS)) {
      for (const column of columns) {
        const rows = db.prepare(`SELECT ${quoteIdentifier(column)} AS value FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} IS NOT NULL`).all() as Array<{ value: unknown }>;
        const count = rows.filter((row) => fractional(row.value)).length;
        if (count) fractionalMoneyColumns.push({ table, column, rows: count });
      }
    }
    const timestampFormats: Record<string, Record<string, Record<string, number>>> = {};
    for (const [table, columns] of Object.entries(TIMESTAMP_COLUMNS)) {
      timestampFormats[table] = {};
      for (const column of columns) {
        const rows = db.prepare(`SELECT ${quoteIdentifier(column)} AS value FROM ${quoteIdentifier(table)}`).all() as Array<{ value: unknown }>;
        const counts: Record<string, number> = {};
        for (const row of rows) {
          const kind = timestampFormat(row.value);
          counts[kind] = (counts[kind] ?? 0) + 1;
        }
        timestampFormats[table][column] = counts;
      }
    }
    const foreignKeyViolations = inspectForeignKeyViolations(db);
    const branchlessTechnicianIds = (db.prepare("SELECT id FROM user WHERE role = ? AND cabang_id IS NULL ORDER BY id").all("teknisi") as Array<{ id: number }>).map((row) => Number(row.id));
    const cashLinkAmbiguities = (db.prepare("SELECT sumber AS source, referensi_id AS referenceId, count(*) AS rows FROM kas_masuk WHERE sumber IN (?, ?, ?) AND referensi_id IS NOT NULL GROUP BY sumber, referensi_id HAVING count(*) > 1 ORDER BY sumber, referensi_id").all("penjualan", "service", "topup") as Array<{ source: string; referenceId: number; rows: number }>).map((row) => ({ source: row.source, referenceId: Number(row.referenceId), rows: Number(row.rows) }));

    return {
      sourcePath: absolutePath,
      sourceSha256: createHash("sha256").update(readFileSync(absolutePath)).digest("hex").toUpperCase(),
      tables,
      rowCounts,
      enumDistributions: recordEnumDistributions(db),
      hashFormatCounts: inspectHashFormats(db),
      duplicateIdentifiers,
      foreignKeyViolations,
      branchlessTechnicianIds,
      cashLinkAmbiguities,
      fractionalMoneyColumns,
      timestampFormats,
      actualLegacyTimezone: process.env.APP_TIMEZONE ?? null,
    };
  } finally {
    db.close();
  }
}

export function expectedLegacyTablesPresent(report: LegacyInspection): boolean {
  const names = new Set(report.tables.map((table) => table.name));
  return LEGACY_TABLES.every((table) => names.has(table)) && report.tables.length === LEGACY_TABLES.length;
}
