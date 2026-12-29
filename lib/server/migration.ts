import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fstatSync,
  fsyncSync,
  linkSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import {
  expectedLegacyTablesPresent,
  inspectLegacy,
  LEGACY_TABLES,
  type LegacyInspection,
  verifyConvertedMoney,
} from "./legacy";
import { parseLegacyMoney } from "./money";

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

const SIGNED_MONEY_COLUMNS = new Set([
  "penjualan.laba",
  "penjualan_item.laba",
  "service.laba_jasa",
  "service.laba_sparepart",
  "service_sparepart.laba",
  "top_up.biaya_admin",
]);

const ENUMS: Record<string, Record<string, readonly string[]>> = {
  user: { role: ["admin", "kasir", "teknisi"] },
  penjualan: {
    status: ["selesai", "dibatalkan"],
    status_pembayaran: ["lunas", "kasbon"],
  },
  service: { status: ["proses", "selesai", "dibatalkan"] },
  retur: {
    tipe: ["pelanggan", "supplier"],
    referensi_tipe: ["penjualan", "service"],
  },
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

const LEGACY_FKS = [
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

const RECEIPT_KEYS: Record<string, readonly string[]> = {
  penjualan: ["cabang_id", "no_nota"],
  service: ["cabang_id", "no_nota"],
  top_up: ["cabang_id", "no_nota"],
  retur: ["cabang_id", "no_retur"],
};

const TARGET_TABLES = [...LEGACY_TABLES, "nota_sequence", "mutation_request"] as const;
const OPERATIONAL_SOURCE = resolve(process.cwd(), "database", "sparepart.db");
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

const CASH_OUT_ORIGINS = ["manual", "return", "wallet_refill", "wallet_adjustment"] as const;
type CashOutOrigin = (typeof CASH_OUT_ORIGINS)[number];
type CashOutMapping = { sourceId: number; origin: CashOutOrigin; targetId?: number };
type TimestampMode = "preserve" | "utc";
type TimestampFieldPolicy = { mode: TimestampMode; timezone: string };

export type MigrationPolicy = {
  version?: number;
  money?: {
    scale?: number;
    rounding?: string;
    allowRounding?: boolean;
    precision?: string;
  };
  timestamps?: {
    fields?: Record<string, { mode?: string; timezone?: string }>;
    mode?: string;
    timezone?: string;
  };
  time?: {
    fields?: Record<string, { mode?: string; timezone?: string }>;
    mode?: string;
    timezone?: string;
  };
  timestampFields?: Record<string, { mode?: string; timezone?: string }>;
  timezone?: string;
  cashOutMappings?: CashOutMapping[] | Record<string, Omit<CashOutMapping, "sourceId">>;
  cashOut?: { mappings?: MigrationPolicy["cashOutMappings"] };
  mappings?: { kasKeluar?: MigrationPolicy["cashOutMappings"] };
};

export type MigrationBlocker = {
  code: string;
  table?: string;
  column?: string;
  rowid?: number;
  referenceId?: number;
  count?: number;
};

export type LegacyCliInspection = LegacyInspection & {
  blockers: MigrationBlocker[];
  expectedTables: readonly string[];
  operationalSource: string;
};

export type ConversionOptions = {
  sourcePath: string;
  targetPath: string;
  policyPath?: string;
  policy?: MigrationPolicy;
};

export type ConversionSummary = {
  sourcePath: string;
  targetPath: string;
  sourceSha256: string;
  targetSha256: string;
  rowCounts: Record<string, number>;
  linkedCashIn: number;
  linkedCashOut: number;
};

export type ReconciliationSummary = {
  sourcePath: string;
  targetPath: string;
  sourceSha256: string;
  targetSha256: string;
  rowCounts: Record<string, number>;
};

type Row = Record<string, unknown>;

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function absoluteFile(path: string, label: string): string {
  const absolute = resolve(path);
  if (!existsSync(absolute) || !statSync(absolute).isFile()) {
    throw new Error(`${label} must be an existing file`);
  }
  return absolute;
}

function sourceAbsolute(path: string): string {
  return absoluteFile(path, "Source");
}

function targetAbsolute(path: string): string {
  const absolute = resolve(path);
  if (absolute.toLocaleLowerCase("en-US") === OPERATIONAL_SOURCE.toLocaleLowerCase("en-US")) {
    throw new Error("The operational legacy database cannot be a writable target");
  }
  if (existsSync(absolute)) throw new Error("Target already exists; choose a new path");
  if (existsSync(`${absolute}-wal`) || existsSync(`${absolute}-shm`)) {
    throw new Error("Target sidecar already exists; choose a new path");
  }
  if (!existsSync(dirname(absolute)) || !statSync(dirname(absolute)).isDirectory()) {
    throw new Error("Target parent directory must already exist");
  }
  return absolute;
}

function assertDistinctPaths(sourcePath: string, targetPath: string): void {
  if (sourcePath.toLocaleLowerCase("en-US") === targetPath.toLocaleLowerCase("en-US")) {
    throw new Error("Source and target must be different paths");
  }
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex").toUpperCase();
}

function normalize(value: unknown): string {
  return String(value ?? "").trim().toLocaleLowerCase("en-US");
}

function isIntegerId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function rowsById(db: Database.Database, table: string, columns = "*"): Row[] {
  return db.prepare(`SELECT ${columns} FROM ${quoteIdentifier(table)} ORDER BY id`).all() as Row[];
}

function tableNames(db: Database.Database): string[] {
  return (db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>).map((row) => row.name);
}

function tableExists(db: Database.Database, table: string): boolean {
  return tableNames(db).includes(table);
}

function readPolicy(policyPath: string): MigrationPolicy {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(absoluteFile(policyPath, "Policy"), "utf8"));
  } catch {
    throw new Error("Policy must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Policy must be a JSON object");
  }
  return parsed as MigrationPolicy;
}

function timestampFieldEntries(policy: MigrationPolicy): Record<string, { mode?: string; timezone?: string }> {
  const fields = policy.timestamps?.fields ?? policy.time?.fields ?? policy.timestampFields;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new Error("Policy must provide a per-field timestamp policy");
  }
  return fields;
}

function validIanaTimezone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Policy timezone must be a valid IANA timezone");
  }
  const timezone = value.trim();
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date(0));
  } catch {
    throw new Error("Policy timezone must be a valid IANA timezone");
  }
  return timezone;
}

function timestampPolicies(policy: MigrationPolicy): Map<string, TimestampFieldPolicy> {
  const fields = timestampFieldEntries(policy);
  const expected = Object.entries(TIMESTAMP_COLUMNS).flatMap(([table, columns]) => columns.map((column) => `${table}.${column}`));
  const expectedSet = new Set(expected);
  const result = new Map<string, TimestampFieldPolicy>();
  for (const key of expected) {
    const entry = fields[key];
    if (!entry || typeof entry !== "object") {
      throw new Error(`Policy must provide a per-field timestamp policy for ${key}`);
    }
    const mode = entry.mode;
    if (mode !== "preserve" && mode !== "utc") {
      throw new Error(`Timestamp policy for ${key} must choose preserve or utc`);
    }
    result.set(key, { mode, timezone: validIanaTimezone(entry.timezone) });
  }
  for (const key of Object.keys(fields)) {
    if (!expectedSet.has(key)) throw new Error(`Policy contains an unknown timestamp field ${key}`);
  }
  return result;
}

function cashOutMappings(policy: MigrationPolicy): Map<number, CashOutMapping> {
  const raw = policy.cashOutMappings ?? policy.cashOut?.mappings ?? policy.mappings?.kasKeluar;
  if (raw === undefined) return new Map();
  const entries: Array<{ sourceId: unknown; mapping: unknown }> = Array.isArray(raw)
    ? raw.map((mapping) => ({ sourceId: (mapping as { sourceId?: unknown })?.sourceId, mapping }))
    : Object.entries(raw).map(([sourceId, mapping]) => ({ sourceId, mapping }));
  const result = new Map<number, CashOutMapping>();
  for (const { sourceId: rawSourceId, mapping } of entries) {
    const sourceId = typeof rawSourceId === "number" ? rawSourceId : Number(String(rawSourceId).trim());
    if (!Number.isSafeInteger(sourceId) || sourceId < 1 || !mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
      throw new Error("Policy cash-out mappings must name safe source row IDs");
    }
    const origin = (mapping as { origin?: unknown }).origin;
    const rawTargetId = (mapping as { targetId?: unknown }).targetId;
    const targetId = rawTargetId === undefined || rawTargetId === null ? undefined : Number(rawTargetId);
    if (!CASH_OUT_ORIGINS.includes(origin as CashOutOrigin)) {
      throw new Error("Policy cash-out mappings must choose a supported target origin");
    }
    if (origin === "manual") {
      if (targetId !== undefined) throw new Error("Manual cash-out mappings cannot name a target ID");
    } else if (!Number.isSafeInteger(targetId) || (targetId as number) < 1) {
      throw new Error("Automatic cash-out mappings must name a safe target ID");
    }
    if (result.has(sourceId)) throw new Error("Policy cash-out mappings cannot repeat a source row ID");
    result.set(sourceId, { sourceId, origin: origin as CashOutOrigin, ...(targetId === undefined ? {} : { targetId }) });
  }
  return result;
}

function validatePolicy(policy: MigrationPolicy): void {
  if (policy.version !== 1) throw new Error("Policy version 1 is required");
  if (policy.money?.scale !== 100 || policy.money.rounding !== "half-up") {
    throw new Error("Policy must explicitly approve scale 100 and half-up money conversion");
  }
  if (typeof policy.money.allowRounding !== "boolean" && !["round", "allow-rounding"].includes(policy.money.precision ?? "")) {
    throw new Error("Policy must explicitly approve legacy precision handling");
  }
  timestampPolicies(policy);
  cashOutMappings(policy);
}

function policyAllowsRounding(policy?: MigrationPolicy): boolean {
  return policy?.money?.allowRounding === true || ["round", "allow-rounding"].includes(policy?.money?.precision ?? "");
}

function hasExtraPrecision(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  const match = /^[-+]?\d+(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match) return false;
  return (match[1]?.length ?? 0) - Number(match[2] ?? 0) > 2;
}

function sourceValue(value: unknown): string | number {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string" || typeof value === "number") return value;
  throw new Error("Legacy money value has an unsupported storage type");
}

function checkMoneyValues(db: Database.Database, policy?: MigrationPolicy): MigrationBlocker[] {
  const blockers: MigrationBlocker[] = [];
  for (const [table, columns] of Object.entries(MONEY_COLUMNS)) {
    if (!tableExists(db, table)) continue;
    for (const column of columns) {
      for (const row of db
        .prepare(`SELECT id, ${quoteIdentifier(column)} AS value FROM ${quoteIdentifier(table)} ORDER BY id`)
        .all() as Array<{ id: unknown; value: unknown }>) {
        if (row.value === null || row.value === undefined) continue;
        const rowid = isIntegerId(row.id) ? row.id : undefined;
        if (hasExtraPrecision(row.value) && !policyAllowsRounding(policy)) {
          blockers.push({ code: "unapproved-money-precision", table, column, rowid });
          continue;
        }
        try {
          const converted = parseLegacyMoney(sourceValue(row.value), {
            allowNegative: true,
            field: `${table}.${column}`,
          });
          if (!SIGNED_MONEY_COLUMNS.has(`${table}.${column}`) && converted < 0n) {
            blockers.push({ code: "negative-money", table, column, rowid });
          }
        } catch {
          blockers.push({ code: "invalid-money", table, column, rowid });
        }
      }
    }
  }
  return blockers;
}

function checkEnums(db: Database.Database): MigrationBlocker[] {
  const blockers: MigrationBlocker[] = [];
  for (const [table, columns] of Object.entries(ENUMS)) {
    if (!tableExists(db, table)) continue;
    for (const [column, allowed] of Object.entries(columns)) {
      const accepted = new Set(allowed);
      for (const row of db
        .prepare(`SELECT id, ${quoteIdentifier(column)} AS value FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} IS NOT NULL ORDER BY id`)
        .all() as Array<{ id: unknown; value: unknown }>) {
        if (!accepted.has(String(row.value))) {
          blockers.push({
            code: "unknown-enum",
            table,
            column,
            rowid: isIntegerId(row.id) ? row.id : undefined,
          });
        }
      }
    }
  }
  return blockers;
}

function duplicateGroups(
  db: Database.Database,
  table: string,
  keyColumns: readonly string[],
  normalizedColumns: readonly string[] = [],
): Array<{ ids: number[] }> {
  if (!tableExists(db, table)) return [];
  const rows = db.prepare(`SELECT id, ${keyColumns.map(quoteIdentifier).join(", ")} FROM ${quoteIdentifier(table)} ORDER BY id`).all() as Row[];
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const values = keyColumns.map((column) => {
      const value = row[column];
      return normalizedColumns.includes(column) ? normalize(value) : String(value ?? "");
    });
    const key = values.join("\u0000");
    const ids = groups.get(key) ?? [];
    if (isIntegerId(row.id)) ids.push(row.id);
    groups.set(key, ids);
  }
  return [...groups.values()].filter((ids) => ids.length > 1).map((ids) => ({ ids }));
}

function checkNormalizedCollisions(db: Database.Database): MigrationBlocker[] {
  const blockers: MigrationBlocker[] = [];
  const definitions: Array<[string, string[], string[]]> = [
    ["cabang", ["nama"], ["nama"]],
    ["wallet", ["cabang_id", "nama"], ["nama"]],
    ["sparepart", ["cabang_id", "kode"], ["kode"]],
  ];
  for (const [table, keyColumns, normalizedColumns] of definitions) {
    for (const group of duplicateGroups(db, table, keyColumns, normalizedColumns)) {
      blockers.push({ code: "normalized-collision", table, rowid: group.ids[0], count: group.ids.length });
    }
  }
  for (const [table, keyColumns] of Object.entries(RECEIPT_KEYS)) {
    for (const group of duplicateGroups(db, table, keyColumns)) {
      blockers.push({ code: "duplicate-receipt", table, rowid: group.ids[0], count: group.ids.length });
    }
  }
  return blockers;
}

function checkForeignKeys(db: Database.Database): MigrationBlocker[] {
  const blockers: MigrationBlocker[] = [];
  const declared = db.pragma("foreign_key_check") as Array<{ table: string; rowid: number }>;
  for (const row of declared) blockers.push({ code: "foreign-key-violation", table: row.table, rowid: Number(row.rowid) });
  for (const [table, column, parent] of LEGACY_FKS) {
    if (!tableExists(db, table) || !tableExists(db, parent)) continue;
    const rows = db
      .prepare(`SELECT id FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${quoteIdentifier(parent)} WHERE ${quoteIdentifier(parent)}.id = ${quoteIdentifier(table)}.${quoteIdentifier(column)}) ORDER BY id`)
      .all() as Array<{ id: unknown }>;
    for (const row of rows) {
      blockers.push({ code: "foreign-key-violation", table, rowid: isIntegerId(row.id) ? row.id : undefined });
    }
  }
  return blockers;
}

function checkBranchAssignments(db: Database.Database): MigrationBlocker[] {
  if (!tableExists(db, "user")) return [];
  return (db
    .prepare("SELECT id FROM user WHERE role IN ('kasir', 'teknisi') AND cabang_id IS NULL ORDER BY id")
    .all() as Array<{ id: unknown }>).map((row) => ({
    code: "branchless-non-admin",
    table: "user",
    rowid: isIntegerId(row.id) ? row.id : undefined,
  }));
}

class TimestampParseError extends Error {
  constructor(readonly kind: "invalid-timestamp" | "ambiguous-timestamp" | "nonexistent-timestamp") {
    super(kind);
  }
}

type CalendarParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};

function calendarMilliseconds(parts: CalendarParts): number {
  if (parts.year < 1 || parts.year > 9999 || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.hour > 23 || parts.minute > 59 || parts.second > 59 || parts.millisecond > 999) {
    throw new TimestampParseError("invalid-timestamp");
  }
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second, parts.millisecond);
  if (date.getUTCFullYear() !== parts.year || date.getUTCMonth() !== parts.month - 1 || date.getUTCDate() !== parts.day || date.getUTCHours() !== parts.hour || date.getUTCMinutes() !== parts.minute || date.getUTCSeconds() !== parts.second || date.getUTCMilliseconds() !== parts.millisecond) {
    throw new TimestampParseError("invalid-timestamp");
  }
  return date.getTime();
}

function localDateTimeParts(text: string): { parts: CalendarParts; offsetMinutes: number | null } {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(text);
  if (!match) throw new TimestampParseError("invalid-timestamp");
  const hasTime = match[4] !== undefined;
  if (!hasTime && match[8] !== undefined) throw new TimestampParseError("invalid-timestamp");
  const parts: CalendarParts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4] ?? 0),
    minute: Number(match[5] ?? 0),
    second: Number(match[6] ?? 0),
    millisecond: Number((match[7] ?? "").padEnd(3, "0") || 0),
  };
  calendarMilliseconds(parts);
  let offsetMinutes: number | null = null;
  if (match[8]) {
    if (match[8] === "Z") offsetMinutes = 0;
    else {
      const offset = /([+-])(\d{2}):?(\d{2})/.exec(match[8]);
      if (!offset || Number(offset[2]) > 23 || Number(offset[3]) > 59) throw new TimestampParseError("invalid-timestamp");
      offsetMinutes = (Number(offset[2]) * 60 + Number(offset[3])) * (offset[1] === "+" ? 1 : -1);
    }
  }
  return { parts, offsetMinutes };
}

function formatTimezoneParts(instant: number, timezone: string): CalendarParts {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant)).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    millisecond: 0,
  };
}

function sameCalendarSecond(left: CalendarParts, right: CalendarParts): boolean {
  return left.year === right.year && left.month === right.month && left.day === right.day && left.hour === right.hour && left.minute === right.minute && left.second === right.second;
}

function localToUtc(parts: CalendarParts, timezone: string): number {
  const naive = calendarMilliseconds({ ...parts, millisecond: 0 });
  const offsets = new Set<number>();
  for (const hours of [-48, -36, -24, -12, 0, 12, 24, 36, 48]) {
    const instant = naive + hours * 60 * 60 * 1000;
    const local = formatTimezoneParts(instant, timezone);
    offsets.add(Math.round((calendarMilliseconds(local) - instant) / 60000));
  }
  const matches = [...offsets]
    .map((offset) => naive - offset * 60000)
    .filter((instant) => sameCalendarSecond(formatTimezoneParts(instant, timezone), parts));
  if (matches.length === 0) throw new TimestampParseError("nonexistent-timestamp");
  if (matches.length > 1) throw new TimestampParseError("ambiguous-timestamp");
  return matches[0] + parts.millisecond;
}

function normalizeTimestamp(value: unknown, field: TimestampFieldPolicy): unknown {
  if (value === null || value === undefined || value === "") return value;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) {
    const epoch = Number(text);
    if (!Number.isFinite(epoch) || !Number.isSafeInteger(epoch) || epoch < 0 || epoch > 8640000000000000) throw new TimestampParseError("invalid-timestamp");
    return field.mode === "utc" ? new Date(epoch).toISOString() : value;
  }
  const { parts, offsetMinutes } = localDateTimeParts(text);
  if (field.mode === "preserve") return value;
  const utcMilliseconds = offsetMinutes === null
    ? localToUtc(parts, field.timezone)
    : calendarMilliseconds(parts) - offsetMinutes * 60000;
  const instant = new Date(utcMilliseconds);
  if (!Number.isFinite(instant.getTime())) throw new TimestampParseError("invalid-timestamp");
  return instant.toISOString();
}

function checkTimestamps(db: Database.Database, policy?: MigrationPolicy): MigrationBlocker[] {
  if (!policy) return [];
  const fields = timestampPolicies(policy);
  const blockers: MigrationBlocker[] = [];
  for (const [table, columns] of Object.entries(TIMESTAMP_COLUMNS)) {
    if (!tableExists(db, table)) continue;
    for (const column of columns) {
      const field = fields.get(`${table}.${column}`) as TimestampFieldPolicy;
      for (const row of db
        .prepare(`SELECT id, ${quoteIdentifier(column)} AS value FROM ${quoteIdentifier(table)} ORDER BY id`)
        .all() as Array<{ id: unknown; value: unknown }>) {
        try {
          normalizeTimestamp(row.value, field);
        } catch (error) {
          blockers.push({
            code: error instanceof TimestampParseError ? error.kind : "invalid-timestamp",
            table,
            column,
            rowid: isIntegerId(row.id) ? row.id : undefined,
          });
        }
      }
    }
  }
  return blockers;
}

function referenceKind(value: unknown): "sale" | "service" | "topup" | "payment" | "manual" | "unknown" {
  const text = normalize(value).replaceAll("_", "").replaceAll("-", "");
  if (text === "penjualan" || text === "sale") return "sale";
  if (text === "service") return "service";
  if (text === "topup") return "topup";
  if (text === "piutang" || text === "pembayaranpiutang" || text === "payment") return "payment";
  if (text === "manual") return "manual";
  return "unknown";
}

function referenceId(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

function checkCashLinks(db: Database.Database): MigrationBlocker[] {
  const blockers: MigrationBlocker[] = [];
  if (!tableExists(db, "kas_masuk")) return blockers;
  const cashRows = db.prepare("SELECT id, sumber, referensi_id, nominal, tanggal, cabang_id FROM kas_masuk ORDER BY id").all() as Array<{
    id: unknown;
    sumber: unknown;
    referensi_id: unknown;
    nominal: unknown;
    tanggal: unknown;
    cabang_id: unknown;
  }>;
  const grouped = new Map<string, number[]>();
  for (const row of cashRows) {
    const kind = referenceKind(row.sumber);
    const id = isIntegerId(row.id) ? row.id : undefined;
    const ref = referenceId(row.referensi_id);
    if (kind === "manual") {
      if (row.referensi_id !== null && row.referensi_id !== undefined) {
        blockers.push({ code: "unmapped-cash-reference", table: "kas_masuk", rowid: id });
      }
      continue;
    }
    if (kind === "unknown" || ref === null) {
      blockers.push({ code: "unmapped-cash-source", table: "kas_masuk", rowid: id, referenceId: ref ?? undefined });
      continue;
    }
    const key = `${kind}:${ref}`;
    const ids = grouped.get(key) ?? [];
    if (id !== undefined) ids.push(id);
    grouped.set(key, ids);
    const parent = kind === "sale" ? "penjualan" : kind === "service" ? "service" : kind === "topup" ? "top_up" : "penjualan";
    const parentRow = db.prepare(`SELECT id, cabang_id FROM ${quoteIdentifier(parent)} WHERE id = ?`).get(ref) as { id?: number; cabang_id?: number } | undefined;
    if (!parentRow) {
      blockers.push({ code: "unmapped-cash-reference", table: "kas_masuk", rowid: id, referenceId: ref });
      continue;
    }
    if (Number(row.cabang_id) !== Number(parentRow.cabang_id)) {
      blockers.push({ code: "cross-branch-cash-reference", table: "kas_masuk", rowid: id, referenceId: ref });
    }
    if (kind === "payment") {
      const candidates = db.prepare("SELECT id, nominal, tanggal FROM pembayaran_piutang WHERE penjualan_id = ? ORDER BY id").all(ref) as Array<{ id: number; nominal: unknown; tanggal: unknown }>;
      if (candidates.length !== 1) {
        blockers.push({ code: "ambiguous-cash-link", table: "kas_masuk", rowid: id, referenceId: ref, count: candidates.length });
      } else {
        try {
          if (parseLegacyMoney(sourceValue(row.nominal), { allowNegative: true }) !== parseLegacyMoney(sourceValue(candidates[0].nominal), { allowNegative: true })) {
            blockers.push({ code: "unmapped-cash-reference", table: "kas_masuk", rowid: id, referenceId: ref });
          }
        } catch {
          // Money validation reports the non-sensitive field/row separately.
        }
      }
    }
  }
  for (const [key, ids] of grouped) {
    if (ids.length > 1) {
      const [kind, refText] = key.split(":");
      blockers.push({ code: "ambiguous-cash-link", table: "kas_masuk", rowid: ids[0], referenceId: Number(refText), count: ids.length });
      if (kind === "payment") continue;
    }
  }
  return blockers;
}

function checkReturnReferences(db: Database.Database): MigrationBlocker[] {
  if (!tableExists(db, "retur")) return [];
  const blockers: MigrationBlocker[] = [];
  for (const row of db.prepare("SELECT id, referensi_id, referensi_tipe, cabang_id FROM retur WHERE referensi_id IS NOT NULL OR referensi_tipe IS NOT NULL ORDER BY id").all() as Array<{ id: unknown; referensi_id: unknown; referensi_tipe: unknown; cabang_id: unknown }>) {
    const id = isIntegerId(row.id) ? row.id : undefined;
    const ref = referenceId(row.referensi_id);
    const kind = normalize(row.referensi_tipe);
    const parent = kind === "penjualan" ? "penjualan" : kind === "service" ? "service" : null;
    if (!parent || ref === null) {
      blockers.push({ code: "unmapped-return-reference", table: "retur", rowid: id, referenceId: ref ?? undefined });
      continue;
    }
    const parentRow = db.prepare(`SELECT id, cabang_id FROM ${quoteIdentifier(parent)} WHERE id = ?`).get(ref) as { id?: number; cabang_id?: number } | undefined;
    if (!parentRow) blockers.push({ code: "unmapped-return-reference", table: "retur", rowid: id, referenceId: ref });
    else if (Number(row.cabang_id) !== Number(parentRow.cabang_id)) blockers.push({ code: "cross-branch-return-reference", table: "retur", rowid: id, referenceId: ref });
  }
  return blockers;
}

function minorValue(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  return parseLegacyMoney(sourceValue(value), { allowNegative: true });
}

function checkCashOutLinks(db: Database.Database, policy?: MigrationPolicy, requireMappings = true): MigrationBlocker[] {
  if (!tableExists(db, "kas_keluar")) return [];
  const blockers: MigrationBlocker[] = [];
  const mappings = policy ? cashOutMappings(policy) : new Map<number, CashOutMapping>();
  const sourceIds = new Set<number>();
  for (const row of db.prepare("SELECT id, cabang_id FROM kas_keluar ORDER BY id").all() as Array<{ id: unknown; cabang_id: unknown }>) {
    if (!isIntegerId(row.id)) {
      blockers.push({ code: "unmapped-cash-link", table: "kas_keluar" });
      continue;
    }
    sourceIds.add(row.id);
    const mapping = mappings.get(row.id);
    if (!mapping) {
      if (requireMappings) blockers.push({ code: "unmapped-cash-link", table: "kas_keluar", rowid: row.id });
      continue;
    }
    if (mapping.origin === "manual") continue;
    const table = mapping.origin === "return" ? "retur" : "wallet";
    const target = db.prepare(`SELECT id, cabang_id${table === "retur" ? ", tipe" : ""} FROM ${quoteIdentifier(table)} WHERE id = ?`).get(mapping.targetId) as { id?: number; cabang_id?: number; tipe?: string } | undefined;
    if (!target || (table === "retur" && target.tipe !== "pelanggan")) {
      blockers.push({ code: "unmapped-cash-link", table: "kas_keluar", rowid: row.id });
    } else if (Number(target.cabang_id) !== Number(row.cabang_id)) {
      blockers.push({ code: "cross-branch-cash-link", table: "kas_keluar", rowid: row.id, referenceId: mapping.targetId });
    }
  }
  for (const sourceId of mappings.keys()) {
    if (!sourceIds.has(sourceId)) blockers.push({ code: "unused-cash-mapping", table: "kas_keluar", rowid: sourceId });
  }
  return blockers;
}

function duplicateInstallments(sourcePath: string): { groups: number; rows: number } {
  const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    const groups = new Map<string, number>();
    for (const row of db
      .prepare("SELECT penjualan_id, nominal FROM pembayaran_piutang ORDER BY id")
      .all() as Array<{ penjualan_id: unknown; nominal: unknown }>) {
      let nominal: string;
      try {
        nominal = minorValue(row.nominal).toString();
      } catch {
        nominal = String(row.nominal ?? "");
      }
      const key = `${String(row.penjualan_id ?? "")}\u0000${nominal}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
    }
    const duplicates = [...groups.values()].filter((count) => count > 1);
    return {
      groups: duplicates.length,
      rows: duplicates.reduce((total, count) => total + count, 0),
    };
  } finally {
    db.close();
  }
}

function inspectBlockers(sourcePath: string, policy?: MigrationPolicy, options: { requireCashOutMappings?: boolean } = {}): MigrationBlocker[] {
  const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    const names = tableNames(db);
    const blockers: MigrationBlocker[] = [];
    for (const table of LEGACY_TABLES) {
      if (!names.includes(table)) blockers.push({ code: "missing-table", table });
    }
    for (const table of names) {
      if (!(LEGACY_TABLES as readonly string[]).includes(table)) blockers.push({ code: "unexpected-table", table });
    }
    blockers.push(...checkEnums(db));
    blockers.push(...checkForeignKeys(db));
    blockers.push(...checkBranchAssignments(db));
    blockers.push(...checkNormalizedCollisions(db));
    blockers.push(...checkCashLinks(db));
    blockers.push(...checkCashOutLinks(db, policy, options.requireCashOutMappings ?? true));
    blockers.push(...checkReturnReferences(db));
    blockers.push(...checkMoneyValues(db, policy));
    blockers.push(...checkTimestamps(db, policy));
    const unique = new Map<string, MigrationBlocker>();
    for (const blocker of blockers) {
      const key = [blocker.code, blocker.table, blocker.column, blocker.rowid, blocker.referenceId, blocker.count].join("\u0000");
      unique.set(key, blocker);
    }
    return [...unique.values()];
  } finally {
    db.close();
  }
}

function fallbackInspection(sourcePath: string): LegacyCliInspection {
  const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    const names = tableNames(db);
    const rowCounts: Record<string, number> = {};
    for (const table of names) rowCounts[table] = Number((db.prepare(`SELECT count(*) AS count FROM ${quoteIdentifier(table)}`).get() as { count: number }).count);
    return {
      sourcePath,
      sourceSha256: sha256(sourcePath),
      tables: (db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string; sql: string | null }>),
      rowCounts,
      enumDistributions: {},
      hashFormatCounts: {},
      duplicateIdentifiers: {},
      foreignKeyViolations: [],
      branchlessTechnicianIds: [],
      cashLinkAmbiguities: [],
      fractionalMoneyColumns: [],
      timestampFormats: {},
      actualLegacyTimezone: process.env.APP_TIMEZONE ?? null,
      blockers: [{ code: "inspection-failed" }, ...inspectBlockers(sourcePath)],
      expectedTables: LEGACY_TABLES,
      operationalSource: OPERATIONAL_SOURCE,
    };
  } finally {
    db.close();
  }
}

export function inspectLegacyForCli(sourcePath: string): LegacyCliInspection {
  const absolute = sourceAbsolute(sourcePath);
  try {
    const report = inspectLegacy(absolute);
    return {
      ...report,
      duplicateIdentifiers: {
        ...report.duplicateIdentifiers,
        pembayaran_piutang: duplicateInstallments(absolute),
      },
      blockers: inspectBlockers(absolute),
      expectedTables: LEGACY_TABLES,
      operationalSource: OPERATIONAL_SOURCE,
    };
  } catch {
    return fallbackInspection(absolute);
  }
}

const MIGRATIONS_DIR = join(process.cwd(), "prisma", "migrations");

function migrationDirectories(): string[] {
  return readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
}

function migrationSql(directory: string): string {
  return readFileSync(join(MIGRATIONS_DIR, directory, "migration.sql"), "utf8");
}

function targetMigrationSql(): string {
  return migrationSql("20260910000000_target_integrity");
}

function laterMigrationSql(): string[] {
  return migrationDirectories()
    .filter((directory) => directory > "20260910000000_target_integrity")
    .map((directory) => migrationSql(directory));
}

function permitSignedTopupMarginDuringTargetRebuild(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info(top_up)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "biaya_admin")) return;
  db.prepare('UPDATE "top_up" SET "biaya_admin" = 0 WHERE "biaya_admin" < 0').run();
}


type StageClaim = {
  directory: string;
  path: string;
  directoryIdentity: { dev: number; ino: number };
  fileIdentity?: { dev: number; ino: number };
};

function createStageClaim(targetPath: string): StageClaim {
  const directory = mkdtempSync(join(dirname(targetPath), `.migration-stage-${process.pid}-`));
  const identity = statSync(directory);
  return {
    directory,
    path: join(directory, "target.db"),
    directoryIdentity: { dev: Number(identity.dev), ino: Number(identity.ino) },
  };
}

function copyAndMigrate(sourcePath: string, stage: StageClaim): void {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(stage.path, "wx");
    const identity = fstatSync(descriptor);
    stage.fileIdentity = { dev: Number(identity.dev), ino: Number(identity.ino) };
    const sourceBytes = readFileSync(sourcePath);
    writeFileSync(descriptor, sourceBytes);
    fsyncSync(descriptor);
    if (existsSync(`${stage.path}-wal`) || existsSync(`${stage.path}-shm`)) {
      throw new Error("Target sidecar already exists; choose a new path");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error("Staging path already exists; choose a new path");
    }
    throw error;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }

  let db: Database.Database | null = null;
  try {
    db = new Database(stage.path);
    db.pragma("foreign_keys = OFF");
    permitSignedTopupMarginDuringTargetRebuild(db);
    db.exec("BEGIN");
    db.exec(targetMigrationSql());
    for (const sql of laterMigrationSql()) db.exec(sql);
    db.exec("COMMIT");
  } catch (error) {
    try {
      db?.exec("ROLLBACK");
    } catch {
      // The connection may already have been closed by SQLite after a DDL error.
    }
    throw error;
  } finally {
    db?.close();
  }
}

function sameIdentity(path: string, expected: { dev: number; ino: number }): boolean {
  const actual = statSync(path);
  return Number(actual.dev) === expected.dev && Number(actual.ino) === expected.ino;
}

function removeStage(stage: StageClaim | undefined): void {
  if (!stage) return;
  try {
    if (!sameIdentity(stage.directory, stage.directoryIdentity)) return;
    if (stage.fileIdentity && sameIdentity(stage.path, stage.fileIdentity)) unlinkSync(stage.path);
    rmdirSync(stage.directory);
  } catch {
    // Cleanup is best effort and never touches the requested target.
  }
}

function publishStage(stage: StageClaim, targetPath: string): void {
  if (!stage.fileIdentity || !sameIdentity(stage.path, stage.fileIdentity)) {
    throw new Error("Staging path ownership changed before publish");
  }
  if (existsSync(`${targetPath}-wal`) || existsSync(`${targetPath}-shm`)) {
    throw new Error("Target sidecar already exists; choose a new path");
  }
  try {
    // A hard link is an atomic, no-clobber publish on the same filesystem.
    linkSync(stage.path, targetPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error("Target already exists; choose a new path");
    }
    throw error;
  }
}

function candidatePayment(db: Database.Database, row: { referensi_id: unknown; nominal: unknown }): number | null {
  const ref = referenceId(row.referensi_id);
  if (ref === null) return null;
  const candidates = db.prepare("SELECT id, nominal FROM pembayaran_piutang WHERE penjualan_id = ? ORDER BY id").all(ref) as Array<{ id: number; nominal: unknown }>;
  if (candidates.length !== 1) return null;
  try {
    if (minorValue(row.nominal) !== minorValue(candidates[0].nominal)) return null;
  } catch {
    return null;
  }
  return candidates[0].id;
}

function linkCashRows(targetPath: string, policy: MigrationPolicy): { linkedCashIn: number; linkedCashOut: number } {
  const db = new Database(targetPath);
  let linkedCashIn = 0;
  let linkedCashOut = 0;
  const mappings = cashOutMappings(policy);
  try {
    db.pragma("foreign_keys = ON");
    const update = db.transaction(() => {
      for (const row of db.prepare("SELECT id, sumber, referensi_id, nominal FROM kas_masuk ORDER BY id").all() as Array<{ id: number; sumber: unknown; referensi_id: unknown; nominal: unknown }>) {
        const kind = referenceKind(row.sumber);
        if (kind === "manual") continue;
        const ref = referenceId(row.referensi_id);
        const column = kind === "sale" ? "sale_id" : kind === "service" ? "service_id" : kind === "topup" ? "top_up_id" : "payment_id";
        const linkId = kind === "payment" ? candidatePayment(db, row) : ref;
        if (!linkId) throw new Error(`Cannot link kas_masuk row ${row.id}`);
        const origin = kind === "sale" ? "sale" : kind === "service" ? "service" : kind === "topup" ? "topup" : "payment";
        db.prepare(`UPDATE kas_masuk SET origin = ?, ${column} = ? WHERE id = ?`).run(origin, linkId, row.id);
        linkedCashIn += 1;
      }
      db.prepare("UPDATE kas_keluar SET origin = 'legacy_unresolved', return_id = NULL, wallet_id = NULL").run();
      for (const row of db.prepare("SELECT id FROM kas_keluar ORDER BY id").all() as Array<{ id: number }>) {
        const mapping = mappings.get(row.id);
        if (!mapping) throw new Error(`Cannot link kas_keluar row ${row.id}`);
        if (mapping.origin === "manual") {
          db.prepare("UPDATE kas_keluar SET origin = 'manual', return_id = NULL, wallet_id = NULL WHERE id = ?").run(row.id);
          continue;
        }
        db.prepare("UPDATE kas_keluar SET origin = ?, return_id = ?, wallet_id = ? WHERE id = ?").run(
          mapping.origin,
          mapping.origin === "return" ? mapping.targetId : null,
          mapping.origin === "return" ? null : mapping.targetId,
          row.id,
        );
        linkedCashOut += 1;
      }
    });
    update();
    return { linkedCashIn, linkedCashOut };
  } finally {
    db.close();
  }
}

function updateNormalizedKeys(targetPath: string): void {
  const db = new Database(targetPath);
  try {
    db.transaction(() => {
      for (const row of db.prepare("SELECT id, nama FROM cabang ORDER BY id").all() as Array<{ id: number; nama: unknown }>) {
        db.prepare("UPDATE cabang SET nama_normalized = ? WHERE id = ?").run(normalize(row.nama), row.id);
      }
      for (const row of db.prepare("SELECT id, nama FROM wallet ORDER BY id").all() as Array<{ id: number; nama: unknown }>) {
        db.prepare("UPDATE wallet SET nama_normalized = ? WHERE id = ?").run(normalize(row.nama), row.id);
      }
      for (const row of db.prepare("SELECT id, kode FROM sparepart ORDER BY id").all() as Array<{ id: number; kode: unknown }>) {
        db.prepare("UPDATE sparepart SET kode_normalized = ? WHERE id = ?").run(normalize(row.kode), row.id);
      }
    })();
  } finally {
    db.close();
  }
}

function exactMoneyValue(table: string, column: string, value: unknown): bigint | null {
  if (value === null || value === undefined) return ZERO_DEFAULT_MONEY.has(`${table}.${column}`) ? 0n : null;
  return parseLegacyMoney(sourceValue(value), { allowNegative: true, field: `${table}.${column}` });
}

function normalizeTargetMoney(sourcePath: string, targetPath: string): void {
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const target = new Database(targetPath);
  try {
    source.defaultSafeIntegers(true);
    target.defaultSafeIntegers(true);
    target.transaction(() => {
      for (const [table, columns] of Object.entries(MONEY_COLUMNS)) {
        const rows = source.prepare(`SELECT id, ${columns.map(quoteIdentifier).join(", ")} FROM ${quoteIdentifier(table)} ORDER BY id`).all() as Row[];
        for (const row of rows) {
          for (const column of columns) {
            const exact = exactMoneyValue(table, column, row[column]);
            target.prepare(`UPDATE ${quoteIdentifier(table)} SET ${quoteIdentifier(column)} = ? WHERE id = ?`).run(exact, row.id);
          }
        }
      }

      const paymentTotals = new Map<string, bigint>();
      for (const row of source.prepare("SELECT penjualan_id, nominal FROM pembayaran_piutang ORDER BY id").all() as Array<{ penjualan_id: unknown; nominal: unknown }>) {
        const nominal = exactMoneyValue("pembayaran_piutang", "nominal", row.nominal);
        if (nominal === null) throw new Error("Payment nominal cannot be NULL");
        const key = String(row.penjualan_id);
        paymentTotals.set(key, (paymentTotals.get(key) ?? 0n) + nominal);
      }
      for (const row of source.prepare("SELECT id, dibayar FROM penjualan ORDER BY id").all() as Array<{ id: unknown; dibayar: unknown }>) {
        const paid = exactMoneyValue("penjualan", "dibayar", row.dibayar) ?? 0n;
        const initialPayment = paid - (paymentTotals.get(String(row.id)) ?? 0n);
        target.prepare("UPDATE penjualan SET initial_payment = ? WHERE id = ?").run(initialPayment, row.id);
      }
    })();
  } finally {
    target.close();
    source.close();
  }
}

function normalizeTargetTimestamps(sourcePath: string, targetPath: string, policy: MigrationPolicy): void {
  const fields = timestampPolicies(policy);
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const target = new Database(targetPath);
  try {
    target.transaction(() => {
      for (const [table, columns] of Object.entries(TIMESTAMP_COLUMNS)) {
        for (const column of columns) {
          const field = fields.get(`${table}.${column}`) as TimestampFieldPolicy;
          const rows = source.prepare(`SELECT id, ${quoteIdentifier(column)} AS value FROM ${quoteIdentifier(table)} ORDER BY id`).all() as Array<{ id: unknown; value: unknown }>;
          for (const row of rows) {
            target.prepare(`UPDATE ${quoteIdentifier(table)} SET ${quoteIdentifier(column)} = ? WHERE id = ?`).run(normalizeTimestamp(row.value, field), row.id);
          }
        }
      }
    })();
  } finally {
    target.close();
    source.close();
  }
}

function assertTargetIntegrity(targetPath: string): void {
  const db = new Database(targetPath, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.prepare("PRAGMA integrity_check").get() as { integrity_check?: string };
    if (integrity.integrity_check !== "ok") throw new Error("Target integrity_check did not return ok");
    if ((db.prepare("PRAGMA foreign_key_check").all() as unknown[]).length) throw new Error("Target foreign_key_check returned rows");
    const names = tableNames(db);
    if (names.length !== TARGET_TABLES.length || TARGET_TABLES.some((table) => !names.includes(table))) {
      throw new Error("Target schema does not contain the required tables");
    }
  } finally {
    db.close();
  }
}

function safeConversionError(error: unknown): Error {
  const message = error instanceof Error ? error.message : "unknown conversion error";
  if (/^(?:Target already exists|Target sidecar already exists|Source and target must be different paths|The operational legacy database cannot be a writable target|Integrity table|Normalized key mismatch|Direct cash link mismatch|Branch\/date aggregate mismatch|Target integrity|Target schema)/i.test(message)) {
    return new Error(message);
  }
  const match = /(?:row|record)\s+\d+|[a-z_]+\.[a-z_]+/.test(message) ? message.replace(/\b(?:expected|received|matches|!=|=)\s+[-+]?\d+n?\b/g, "") : "conversion preflight failed";
  return new Error(`Conversion failed closed: ${match}`);
}

function rowCounts(db: Database.Database): Record<string, number> {
  return Object.fromEntries(LEGACY_TABLES.map((table) => [table, Number((db.prepare(`SELECT count(*) AS count FROM ${quoteIdentifier(table)}`).get() as { count: number }).count)]));
}

function assertNoUnresolvedTargetLinks(targetPath: string): void {
  const db = new Database(targetPath, { readonly: true, fileMustExist: true });
  try {
    const unresolvedIn = Number((db.prepare("SELECT count(*) AS count FROM kas_masuk WHERE origin = 'legacy_unresolved'").get() as { count: number }).count);
    const unresolvedOut = Number((db.prepare("SELECT count(*) AS count FROM kas_keluar WHERE origin = 'legacy_unresolved'").get() as { count: number }).count);
    if (unresolvedIn || unresolvedOut) throw new Error("Target contains unresolved cash links");
  } finally {
    db.close();
  }
}

export function convertLegacy(options: ConversionOptions): ConversionSummary {
  const source = sourceAbsolute(options.sourcePath);
  const targetCandidate = resolve(options.targetPath);
  assertDistinctPaths(source, targetCandidate);
  const target = targetAbsolute(targetCandidate);
  if (!options.policyPath) throw new Error("A reviewed policy file is required at --policy");
  const policy = readPolicy(options.policyPath);
  validatePolicy(policy);

  const before = sha256(source);
  const blockers = inspectBlockers(source, policy);
  if (blockers.length) {
    const first = blockers[0];
    const location = [first.table, first.column, first.rowid === undefined ? undefined : `row ${first.rowid}`].filter(Boolean).join(" ");
    throw new Error(`Conversion failed closed: ${first.code}${location ? ` at ${location}` : ""}`);
  }

  let stage: StageClaim | undefined;
  try {
    stage = createStageClaim(target);
    copyAndMigrate(source, stage);
    normalizeTargetMoney(source, stage.path);
    normalizeTargetTimestamps(source, stage.path, policy);
    updateNormalizedKeys(stage.path);
    const links = linkCashRows(stage.path, policy);
    verifyConvertedMoney(source, stage.path);
    assertFreshSchema(stage.path);
    assertPreservedRows(source, stage.path, policy);
    assertTargetIntegrity(stage.path);
    assertIntegrityTables(stage.path);
    assertDirectLinks(source, stage.path, policy);
    assertBranchDateAggregates(source, stage.path, policy);
    assertNoUnresolvedTargetLinks(stage.path);
    const after = sha256(source);
    if (after !== before) throw new Error("Source checksum changed during conversion");
    const targetSha256 = sha256(stage.path);
    const db = new Database(stage.path, { readonly: true, fileMustExist: true });
    let summary: ConversionSummary;
    try {
      summary = {
        sourcePath: source,
        targetPath: target,
        sourceSha256: before,
        targetSha256,
        rowCounts: rowCounts(db),
        ...links,
      };
    } finally {
      db.close();
    }
    publishStage(stage, target);
    removeStage(stage);
    stage = undefined;
    return summary;
  } catch (error) {
    removeStage(stage);
    throw safeConversionError(error);
  }
}

function schemaFingerprint(db: Database.Database): string {
  const rows = db
    .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
    .all() as Array<{ type: string; name: string; tbl_name: string; sql: string | null }>;
  return JSON.stringify(rows);
}

function assertFreshSchema(targetPath: string): void {
  const directory = mkdtempSync(join(dirname(targetPath), `.migration-schema-${process.pid}-`));
  const fresh = join(directory, "fresh.db");
  let freshDb: Database.Database | null = null;
  try {
    freshDb = new Database(fresh);
    freshDb.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "0_legacy", "migration.sql"), "utf8"));
    freshDb.exec(targetMigrationSql());
    for (const sql of laterMigrationSql()) freshDb.exec(sql);
    const expected = schemaFingerprint(freshDb);
    freshDb.close();
    freshDb = null;
    const target = new Database(targetPath, { readonly: true, fileMustExist: true });
    try {
      if (schemaFingerprint(target) !== expected) throw new Error("Target schema differs from a fresh target");
    } finally {
      target.close();
    }
  } finally {
    freshDb?.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

function canonicalValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "bigint") return `${value}n`;
  return JSON.stringify(value);
}

function assertPreservedRows(sourcePath: string, targetPath: string, policy?: MigrationPolicy): void {
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const target = new Database(targetPath, { readonly: true, fileMustExist: true });
  const fields = policy ? timestampPolicies(policy) : undefined;
  try {
    source.defaultSafeIntegers(true);
    target.defaultSafeIntegers(true);
    const paidServices = new Set((source.prepare("SELECT referensi_id FROM kas_masuk WHERE sumber = 'service' AND referensi_id IS NOT NULL").all() as Array<{ referensi_id: unknown }>).map((row) => String(row.referensi_id)));
    for (const table of LEGACY_TABLES) {
      const sourceColumns = source.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as Array<{ name: string }>;
      const money = new Set(MONEY_COLUMNS[table] ?? []);
      const sourceRows = rowsById(source, table);
      const targetRows = rowsById(target, table);
      if (sourceRows.length !== targetRows.length) throw new Error(`Row count mismatch at ${table}`);
      const targetById = new Map(targetRows.map((row) => [String(row.id), row]));
      for (const sourceRow of sourceRows) {
        const targetRow = targetById.get(String(sourceRow.id));
        if (!targetRow) throw new Error(`Missing ${table} row ${String(sourceRow.id)}`);
        for (const column of sourceColumns.map((entry) => entry.name)) {
          if (column === "id") continue;
          if (money.has(column)) {
            const expected = exactMoneyValue(table, column, sourceRow[column]);
            if (targetRow[column] !== expected) throw new Error(`Money mismatch at ${table}.${column} row ${String(sourceRow.id)}`);
          } else {
            const timestampField = fields?.get(`${table}.${column}`);
            // The admin_teknisi_roles migration folds legacy kasir accounts into teknisi.
            const expected = timestampField
              ? normalizeTimestamp(sourceRow[column], timestampField)
              : table === "user" && column === "role" && sourceRow[column] === "kasir" ? "teknisi"
              // The service_paid_status migration turns completed services with recorded cash into dibayar.
              : table === "service" && column === "status" && sourceRow[column] === "selesai" && paidServices.has(String(sourceRow.id)) ? "dibayar" : sourceRow[column];
            if (canonicalValue(expected) !== canonicalValue(targetRow[column])) {
              throw new Error(`Snapshot mismatch at ${table}.${column} row ${String(sourceRow.id)}`);
            }
          }
        }
      }
    }
  } finally {
    target.close();
    source.close();
  }
}

function assertNormalizedKeys(sourcePath: string, targetPath: string): void {
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const target = new Database(targetPath, { readonly: true, fileMustExist: true });
  try {
    for (const [table, sourceColumn, targetColumn] of [
      ["cabang", "nama", "nama_normalized"],
      ["wallet", "nama", "nama_normalized"],
      ["sparepart", "kode", "kode_normalized"],
    ] as const) {
      const sourceRows = source.prepare(`SELECT id, ${quoteIdentifier(sourceColumn)} AS value FROM ${quoteIdentifier(table)} ORDER BY id`).all() as Array<{ id: unknown; value: unknown }>;
      const targetRows = target.prepare(`SELECT id, ${quoteIdentifier(targetColumn)} AS value FROM ${quoteIdentifier(table)} ORDER BY id`).all() as Array<{ id: unknown; value: unknown }>;
      const targetById = new Map(targetRows.map((row) => [String(row.id), row]));
      for (const sourceRow of sourceRows) {
        const targetRow = targetById.get(String(sourceRow.id));
        if (!targetRow || targetRow.value !== normalize(sourceRow.value)) {
          throw new Error(`Normalized key mismatch at ${table} row ${String(sourceRow.id)}`);
        }
      }
    }
  } finally {
    target.close();
    source.close();
  }
}

function assertIntegrityTables(targetPath: string): void {
  const db = new Database(targetPath, { readonly: true, fileMustExist: true });
  try {
    for (const table of ["nota_sequence", "mutation_request"] as const) {
      if (!tableExists(db, table)) throw new Error(`Missing integrity table ${table}`);
      const count = Number((db.prepare(`SELECT count(*) AS count FROM ${quoteIdentifier(table)}`).get() as { count: number }).count);
      if (count !== 0) throw new Error(`Integrity table ${table} is not empty`);
    }
  } finally {
    db.close();
  }
}

function assertDirectLinks(sourcePath: string, targetPath: string, policy?: MigrationPolicy): void {
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const target = new Database(targetPath, { readonly: true, fileMustExist: true });
  const mappings = policy ? cashOutMappings(policy) : new Map<number, CashOutMapping>();
  try {
    const targetCashIn = new Map((target.prepare("SELECT id, origin, sale_id, service_id, top_up_id, payment_id FROM kas_masuk ORDER BY id").all() as Array<Record<string, unknown>>).map((row) => [String(row.id), row]));
    for (const row of source.prepare("SELECT id, sumber, referensi_id, nominal FROM kas_masuk ORDER BY id").all() as Array<{ id: unknown; sumber: unknown; referensi_id: unknown; nominal: unknown }>) {
      const targetRow = targetCashIn.get(String(row.id));
      if (!targetRow) throw new Error(`Direct cash link mismatch at kas_masuk row ${String(row.id)}`);
      const kind = referenceKind(row.sumber);
      const ref = referenceId(row.referensi_id);
      const expected: Record<string, unknown> = { sale_id: null, service_id: null, top_up_id: null, payment_id: null };
      if (kind === "manual") expected.origin = "manual";
      else {
        if (ref === null) throw new Error(`Direct cash link mismatch at kas_masuk row ${String(row.id)}`);
        const linkId = kind === "payment" ? candidatePayment(source, row) : ref;
        if (!linkId) throw new Error(`Direct cash link mismatch at kas_masuk row ${String(row.id)}`);
        expected.origin = kind === "sale" ? "sale" : kind === "service" ? "service" : kind === "topup" ? "topup" : "payment";
        expected[kind === "sale" ? "sale_id" : kind === "service" ? "service_id" : kind === "topup" ? "top_up_id" : "payment_id"] = linkId;
      }
      for (const [column, value] of Object.entries(expected)) {
        if (targetRow[column] !== value) throw new Error(`Direct cash link mismatch at kas_masuk row ${String(row.id)}`);
      }
    }

    const targetCashOut = new Map((target.prepare("SELECT id, origin, return_id, wallet_id, cabang_id FROM kas_keluar ORDER BY id").all() as Array<Record<string, unknown>>).map((row) => [String(row.id), row]));
    for (const row of source.prepare("SELECT id, cabang_id FROM kas_keluar ORDER BY id").all() as Array<{ id: unknown; cabang_id: unknown }>) {
      const targetRow = targetCashOut.get(String(row.id));
      if (!targetRow || targetRow.origin === "legacy_unresolved") throw new Error(`Direct cash link mismatch at kas_keluar row ${String(row.id)}`);
      const mapping = isIntegerId(row.id) ? mappings.get(row.id) : undefined;
      if (mapping && targetRow.origin !== mapping.origin) throw new Error(`Direct cash link mismatch at kas_keluar row ${String(row.id)}`);
      if (mapping?.origin === "manual") {
        if (targetRow.return_id !== null || targetRow.wallet_id !== null) throw new Error(`Direct cash link mismatch at kas_keluar row ${String(row.id)}`);
        continue;
      }
      const origin = String(targetRow.origin);
      const targetId = origin === "return" ? targetRow.return_id : ["wallet_refill", "wallet_adjustment"].includes(origin) ? targetRow.wallet_id : null;
      if (!["manual", "return", "wallet_refill", "wallet_adjustment"].includes(origin)) throw new Error(`Direct cash link mismatch at kas_keluar row ${String(row.id)}`);
      if (origin === "manual") {
        if (targetRow.return_id !== null || targetRow.wallet_id !== null) throw new Error(`Direct cash link mismatch at kas_keluar row ${String(row.id)}`);
        continue;
      }
      if (mapping && targetId !== mapping.targetId) throw new Error(`Direct cash link mismatch at kas_keluar row ${String(row.id)}`);
      const table = origin === "return" ? "retur" : "wallet";
      const linked = target.prepare(`SELECT cabang_id${table === "retur" ? ", tipe" : ""} FROM ${quoteIdentifier(table)} WHERE id = ?`).get(targetId) as { cabang_id?: unknown; tipe?: string } | undefined;
      if (!linked || (table === "retur" && linked.tipe !== "pelanggan") || Number(linked.cabang_id) !== Number(row.cabang_id)) {
        throw new Error(`Direct cash link mismatch at kas_keluar row ${String(row.id)}`);
      }
    }
  } finally {
    target.close();
    source.close();
  }
}

const BRANCH_DATE_AGGREGATES = [
  ["penjualan", "tanggal", ["total", "diskon", "laba", "dibayar", "sisa"]],
  ["service", "tanggal", ["total_jasa", "total_sparepart", "laba_jasa", "laba_sparepart", "total"]],
  ["top_up", "tanggal", ["nominal", "biaya_admin", "total_bayar"]],
  ["kas_masuk", "tanggal", ["nominal"]],
  ["kas_keluar", "tanggal", ["nominal"]],
  ["retur", "tanggal", ["nominal"]],
] as const;

function targetMoneyValue(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  return BigInt(String(value));
}

function aggregateSnapshot(db: Database.Database, sourceSide: boolean, policy?: MigrationPolicy): string {
  db.defaultSafeIntegers(true);
  const fields = policy ? timestampPolicies(policy) : undefined;
  const snapshot: Record<string, Record<string, Record<string, bigint>>> = {};
  for (const [table, dateColumn, moneyColumns] of BRANCH_DATE_AGGREGATES) {
    const rows = db.prepare(`SELECT cabang_id, ${quoteIdentifier(dateColumn)}, ${moneyColumns.map(quoteIdentifier).join(", ")} FROM ${quoteIdentifier(table)} ORDER BY id`).all() as Array<Record<string, unknown>>;
    const groups = new Map<string, Record<string, bigint>>();
    for (const row of rows) {
      const field = fields?.get(`${table}.${dateColumn}`);
      const timestamp = field ? normalizeTimestamp(row[dateColumn], field) : row[dateColumn];
      const key = `${String(row.cabang_id)}\u0000${String(timestamp ?? "null").slice(0, 10)}`;
      const totals = groups.get(key) ?? Object.fromEntries(moneyColumns.map((column) => [column, 0n]));
      for (const column of moneyColumns) {
        const amount = sourceSide ? exactMoneyValue(table, column, row[column]) : targetMoneyValue(row[column]);
        totals[column] += amount ?? 0n;
      }
      groups.set(key, totals);
    }
    snapshot[table] = Object.fromEntries([...groups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([key, totals]) => [key, totals]));
  }
  return JSON.stringify(snapshot, (_key, value) => typeof value === "bigint" ? `${value}n` : value);
}

function assertBranchDateAggregates(sourcePath: string, targetPath: string, policy?: MigrationPolicy): void {
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const target = new Database(targetPath, { readonly: true, fileMustExist: true });
  try {
    const sourceSnapshot = aggregateSnapshot(source, true, policy);
    const targetSnapshot = aggregateSnapshot(target, false, policy);
    if (sourceSnapshot !== targetSnapshot) throw new Error("Branch/date aggregate mismatch");
  } finally {
    target.close();
    source.close();
  }
}

export function reconcileLegacy(sourcePathInput: string, targetPathInput: string, policyPathInput: string): ReconciliationSummary {
  const source = sourceAbsolute(sourcePathInput);
  const target = absoluteFile(targetPathInput, "Target");
  assertDistinctPaths(source, target);
  if (isOperationalSource(target)) {
    throw new Error("The operational legacy database cannot be a target");
  }
  if (!policyPathInput) throw new Error("A reviewed policy file is required at --policy");
  const policy = readPolicy(policyPathInput);
  validatePolicy(policy);
  const before = sha256(source);
  const blockers = inspectBlockers(source, policy, { requireCashOutMappings: true });
  if (blockers.length) throw new Error(`Reconciliation failed closed: ${blockers[0].code}`);
  try {
    assertFreshSchema(target);
    verifyConvertedMoney(source, target);
    assertPreservedRows(source, target, policy);
    assertTargetIntegrity(target);
    assertIntegrityTables(target);
    assertNormalizedKeys(source, target);
    assertDirectLinks(source, target, policy);
    assertBranchDateAggregates(source, target, policy);
    assertNoUnresolvedTargetLinks(target);
    const after = sha256(source);
    if (after !== before) throw new Error("Source checksum changed during reconciliation");
    const db = new Database(target, { readonly: true, fileMustExist: true });
    try {
      return {
        sourcePath: source,
        targetPath: target,
        sourceSha256: before,
        targetSha256: sha256(target),
        rowCounts: rowCounts(db),
      };
    } finally {
      db.close();
    }
  } catch (error) {
    throw safeConversionError(error);
  }
}

export function isOperationalSource(path: string): boolean {
  const absolute = resolve(path);
  if (absolute.toLocaleLowerCase("en-US") === OPERATIONAL_SOURCE.toLocaleLowerCase("en-US")) return true;
  try {
    return realpathSync(absolute).toLocaleLowerCase("en-US") === realpathSync(OPERATIONAL_SOURCE).toLocaleLowerCase("en-US");
  } catch {
    return false;
  }
}

export { expectedLegacyTablesPresent };
