import Database from "better-sqlite3";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { formatMoney, parseLegacyMoney, parseMoney } from "../lib/server/money";
import { resolveDatabaseUrl } from "../lib/server/db-url";
import { inspectLegacy, LEGACY_TABLES, verifyConvertedMoney } from "../lib/server/legacy";
import { convertLegacy } from "../scripts/convert-legacy";
import { convertLegacy as convertLegacyCore, inspectLegacyForCli, reconcileLegacy } from "../lib/server/migration";

const tempFiles: string[] = [];

function legacyFixture(): string {
  const directory = mkdtempSync(join(tmpdir(), "j-sparepart-migration-"));
  const filename = join(directory, "legacy.db");
  tempFiles.push(filename);
  const db = new Database(filename);
  db.pragma("foreign_keys = OFF");
  db.exec(`
    CREATE TABLE cabang (id INTEGER PRIMARY KEY, nama TEXT NOT NULL, alamat TEXT, telepon TEXT, aktif BOOLEAN, created_at DATETIME);
    CREATE TABLE user (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL, nama_lengkap TEXT NOT NULL, role TEXT NOT NULL, cabang_id INTEGER, aktif BOOLEAN, created_at DATETIME);
    CREATE TABLE pelanggan (id INTEGER PRIMARY KEY, nama TEXT NOT NULL, no_hp TEXT, alamat TEXT, cabang_id INTEGER NOT NULL, created_at DATETIME);
    CREATE TABLE sparepart (id INTEGER PRIMARY KEY, kode TEXT NOT NULL, nama TEXT NOT NULL, harga_beli FLOAT NOT NULL, harga_jual FLOAT NOT NULL, stok INTEGER NOT NULL, cabang_id INTEGER NOT NULL, created_at DATETIME);
    CREATE TABLE jasa_service (id INTEGER PRIMARY KEY, nama TEXT NOT NULL, harga FLOAT NOT NULL, created_at DATETIME);
    CREATE TABLE wallet (id INTEGER PRIMARY KEY, nama TEXT NOT NULL, stok_saldo FLOAT, biaya_admin_default FLOAT, cabang_id INTEGER NOT NULL);
    CREATE TABLE penjualan (id INTEGER PRIMARY KEY, no_nota TEXT NOT NULL, tanggal DATETIME, pelanggan TEXT, total FLOAT, diskon FLOAT, laba FLOAT, status_pembayaran TEXT, dibayar FLOAT, sisa FLOAT, cabang_id INTEGER NOT NULL, user_id INTEGER NOT NULL, status TEXT);
    CREATE TABLE penjualan_item (id INTEGER PRIMARY KEY, penjualan_id INTEGER NOT NULL, sparepart_id INTEGER NOT NULL, jumlah INTEGER NOT NULL, harga_beli FLOAT NOT NULL, harga_jual FLOAT NOT NULL, subtotal FLOAT NOT NULL, laba FLOAT NOT NULL);
    CREATE TABLE pembayaran_piutang (id INTEGER PRIMARY KEY, penjualan_id INTEGER NOT NULL, tanggal DATETIME, nominal FLOAT NOT NULL, user_id INTEGER NOT NULL);
    CREATE TABLE service (id INTEGER PRIMARY KEY, no_nota TEXT NOT NULL, tanggal DATETIME, pelanggan TEXT NOT NULL, no_hp TEXT, merk_hp TEXT, kerusakan TEXT, teknisi_id INTEGER, total_jasa FLOAT, total_sparepart FLOAT, laba_jasa FLOAT, laba_sparepart FLOAT, total FLOAT, cabang_id INTEGER NOT NULL, user_id INTEGER NOT NULL, status TEXT);
    CREATE TABLE service_sparepart (id INTEGER PRIMARY KEY, service_id INTEGER NOT NULL, sparepart_id INTEGER NOT NULL, jumlah INTEGER NOT NULL, harga_beli FLOAT NOT NULL, harga_jual FLOAT NOT NULL, subtotal FLOAT NOT NULL, laba FLOAT NOT NULL);
    CREATE TABLE service_jasa (id INTEGER PRIMARY KEY, service_id INTEGER NOT NULL, jasa_id INTEGER NOT NULL, harga FLOAT NOT NULL);
    CREATE TABLE kas_masuk (id INTEGER PRIMARY KEY, tanggal DATETIME, sumber TEXT NOT NULL, referensi_id INTEGER, nominal FLOAT NOT NULL, keterangan TEXT, cabang_id INTEGER NOT NULL, user_id INTEGER NOT NULL);
    CREATE TABLE kas_keluar (id INTEGER PRIMARY KEY, tanggal DATETIME, keperluan TEXT NOT NULL, nominal FLOAT NOT NULL, keterangan TEXT, cabang_id INTEGER NOT NULL, user_id INTEGER NOT NULL);
    CREATE TABLE retur (id INTEGER PRIMARY KEY, no_retur TEXT NOT NULL, tanggal DATETIME, tipe TEXT NOT NULL, referensi_id INTEGER, referensi_tipe TEXT, sparepart_id INTEGER, jumlah INTEGER NOT NULL, nominal FLOAT NOT NULL, keterangan TEXT, cabang_id INTEGER NOT NULL, user_id INTEGER NOT NULL);
    CREATE TABLE top_up (id INTEGER PRIMARY KEY, no_nota TEXT NOT NULL, tanggal DATETIME, pelanggan TEXT, wallet_id INTEGER NOT NULL, nominal FLOAT NOT NULL, biaya_admin FLOAT, total_bayar FLOAT NOT NULL, user_id INTEGER NOT NULL, cabang_id INTEGER NOT NULL);
  `);
  db.exec(`
    INSERT INTO cabang VALUES (1, 'Cabang Satu', 'Alamat', '000', 1, '2026-09-10 08:00:00');
    INSERT INTO user VALUES (1, 'admin', 'pbkdf2:sha256:600000$hash', 'Admin', 'admin', NULL, 1, '2026-09-10 08:00:00');
    INSERT INTO user VALUES (2, 'kasir', 'scrypt:32768:8:1$hash', 'Kasir', 'kasir', 1, 1, '2026-09-10 08:00:00');
    INSERT INTO user VALUES (3, 'tech', 'bcrypt-hash', 'Teknisi', 'teknisi', NULL, 1, '2026-09-10 08:00:00');
    INSERT INTO sparepart VALUES (1, 'X-1', 'Part', 100000.25, 150000.25, 4, 1, '2026-09-10 08:00:00');
    INSERT INTO sparepart VALUES (2, ' x-1 ', 'Duplicate', 100000, 150000, 4, 1, '2026-09-10 08:00:00');
    INSERT INTO jasa_service VALUES (1, 'Jasa', 50000.25, '2026-09-10 08:00:00');
    INSERT INTO wallet VALUES (1, 'Wallet', 100000, 2000.5, 1);
    INSERT INTO pelanggan VALUES (1, 'Customer PII', '0812', 'Address', 1, '2026-09-10 08:00:00');
    INSERT INTO penjualan VALUES (1, 'J-1', '2026-09-10 08:00:00', 'Customer PII', 300000.5, 0.25, 100000, 'lunas', 300000.5, 0, 1, 2, 'selesai');
    INSERT INTO penjualan_item VALUES (1, 1, 1, 2, 100000.25, 150000.25, 300000.5, 100000);
    INSERT INTO service VALUES (1, 'S-1', '2026-09-10 08:00:00', 'Customer PII', '0812', 'Device', 'Problem', 2, 50000.25, 150000.25, 10000, 50000, 200000.5, 1, 2, 'selesai');
    INSERT INTO service_sparepart VALUES (1, 1, 1, 1, 100000.25, 150000.25, 150000.25, 50000);
    INSERT INTO service_sparepart VALUES (3, 1, 999, 1, 100, 150, 150, 50);
    INSERT INTO service_jasa VALUES (1, 1, 1, 50000.25);
    INSERT INTO service_jasa VALUES (2, 1, 999, 100);
    INSERT INTO top_up VALUES (1, 'T-1', '2026-09-10 08:00:00', 'Customer PII', 1, 100000, 4000, 102000, 2, 1);
    INSERT INTO kas_masuk VALUES (1, '2026-09-10 08:00:00', 'penjualan', 1, 300000.5, 'Sale', 1, 2);
    INSERT INTO kas_masuk VALUES (2, '2026-09-10 08:00:00', 'service', 1, 200000.5, 'Service', 1, 2);
    INSERT INTO kas_masuk VALUES (3, '2026-09-10 08:00:00', 'service', 1, 200000.5, 'Service duplicate', 1, 2);
    INSERT INTO kas_masuk VALUES (4, '2026-09-10 08:00:00', 'topup', 1, 102000, 'Top up', 1, 2);
    INSERT INTO kas_masuk VALUES (5, '2026-09-10 08:00:00', 'manual', NULL, 1000, 'Manual', 1, 2);
    INSERT INTO kas_keluar VALUES (1, '2026-09-10 08:00:00', 'Out', 1000, 'Out', 1, 2);
    INSERT INTO retur VALUES (1, 'R-1', '2026-09-10 08:00:00', 'pelanggan', 1, 'penjualan', 1, 1, 150000.25, 'Return', 1, 2);
  `);
  db.close();
  return filename;
}

function freshTargetFixture(): string {
  const directory = mkdtempSync(join(tmpdir(), "j-sparepart-target-"));
  const filename = join(directory, "target.db");
  tempFiles.push(filename);
  const db = new Database(filename);
  db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "0_legacy", "migration.sql"), "utf8"));
  db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "20260910000000_target_integrity", "migration.sql"), "utf8"));
  db.close();
  return filename;
}

function populatedLegacyFixture(options: { halfCase?: boolean; boundsCase?: boolean } = {}): string {
  const directory = mkdtempSync(join(tmpdir(), "j-sparepart-populated-"));
  const filename = join(directory, "legacy.db");
  tempFiles.push(filename);
  const db = new Database(filename);
  db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "0_legacy", "migration.sql"), "utf8"));
  const partBuy = options.boundsCase ? "92233720368547760" : options.halfCase ? "1.005" : "98000.25";
  const jasaPrice = options.halfCase ? "1.005" : "50000.25";
  const saleProfit = options.boundsCase ? "-92233720368547760" : options.halfCase ? "-1.005" : "100000.00";
  db.exec(`
    PRAGMA foreign_keys = ON;
    INSERT INTO cabang VALUES (1, 'Branch One', 'Address', '000', 1, '2026-09-10 08:00:00');
    INSERT INTO user VALUES (1, 'admin', 'hash-admin', 'Administrator', 'admin', NULL, 1, '2026-09-10 08:00:00');
    INSERT INTO user VALUES (2, 'cashier', 'hash-cashier', 'Cashier', 'kasir', 1, 1, '2026-09-10 08:00:00');
    INSERT INTO user VALUES (3, 'technician', 'hash-technician', 'Technician', 'teknisi', 1, 1, '2026-09-10 08:00:00');
    INSERT INTO pelanggan VALUES (1, 'Snapshot Customer', '0800', 'Customer Address', 1, '2026-09-10 08:00:00');
    INSERT INTO sparepart VALUES (1, 'SP-1', 'Snapshot Part', ${partBuy}, 150000.25, 10, 1, '2026-09-10 08:00:00');
    INSERT INTO jasa_service VALUES (1, 'Snapshot Service', ${jasaPrice}, '2026-09-10 08:00:00');
    INSERT INTO wallet VALUES (1, 'Snapshot Wallet', 100000, 2000.50, 1);
    INSERT INTO penjualan VALUES (1, 'J-1', '2026-09-10 08:00:00', 'Snapshot Customer', 300000.50, 0.25, ${saleProfit}, 'kasbon', 100000.50, 200000.00, 1, 2, 'selesai');
    INSERT INTO penjualan_item VALUES (1, 1, 1, 2, 98000.25, 150000.25, 300000.50, 104000.00);
    INSERT INTO pembayaran_piutang VALUES (1, 1, '2026-09-10 09:00:00', 25000.50, 2);
    INSERT INTO service VALUES (1, 'S-1', '2026-09-10 08:00:00', 'Snapshot Customer', '0800', 'Device', 'Broken screen', 3, 50000.25, 150000.25, -1.01, 50000.00, 200000.50, 1, 2, 'selesai');
    INSERT INTO service_sparepart VALUES (1, 1, 1, 1, 98000.25, 150000.25, 150000.25, 52000.00);
    INSERT INTO service_jasa VALUES (1, 1, 1, ${jasaPrice});
    INSERT INTO kas_masuk VALUES (1, '2026-09-10 10:00:00', 'manual', NULL, 300000.50, 'Manual opening cash', 1, 2);
    INSERT INTO kas_keluar VALUES (1, '2026-09-10 10:00:00', 'Office expense', 1000.25, 'Manual expense', 1, 2);
    INSERT INTO retur VALUES (1, 'R-1', '2026-09-10 11:00:00', 'pelanggan', 1, 'penjualan', 1, 1, 150000.25, 'Customer return', 1, 2);
    INSERT INTO top_up VALUES (1, 'T-1', '2026-09-10 12:00:00', 'Snapshot Customer', 1, 100000, 4000, 102000, 2, 1);
  `);
  db.close();
  return filename;
}

function migratePopulatedLegacyFixture(sourceFilename: string): string {
  const directory = mkdtempSync(join(tmpdir(), "j-sparepart-populated-target-"));
  const filename = join(directory, "target.db");
  tempFiles.push(filename);
  copyFileSync(sourceFilename, filename);
  const db = new Database(filename);
  db.exec(readFileSync(join(process.cwd(), "prisma", "migrations", "20260910000000_target_integrity", "migration.sql"), "utf8"));
  db.close();
  return filename;
}

function cliFixture(options: { ambiguousCash?: boolean; linkedCash?: boolean; linkedCashOut?: boolean } = {}): string {
  const filename = populatedLegacyFixture();
  const db = new Database(filename);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    UPDATE user SET password = 'pbkdf2:sha256:600000$synthetic' WHERE id = 1;
    UPDATE user SET password = 'scrypt:32768:8:1$synthetic' WHERE id = 2;
    UPDATE user SET password = '$2b$12$synthetic' WHERE id = 3;
    INSERT INTO pembayaran_piutang (id, penjualan_id, tanggal, nominal, user_id)
    VALUES (2, 1, '2026-09-11 00:00:00', 25000.50, 2);
  `);
  if (options.linkedCash && !options.ambiguousCash) {
    db.exec(`
      INSERT INTO kas_masuk (id, tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id)
      VALUES (2, '2026-09-10 08:00:01', 'service', 1, 200000.50, 'Service', 1, 2);
    `);
  }
  if (options.ambiguousCash) {
    db.exec(`
      INSERT INTO kas_masuk (id, tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id)
      VALUES (3, '2026-09-11 00:00:00', 'service', 1, 200000.50, 'Service duplicate', 1, 2);
      INSERT INTO kas_masuk (id, tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id)
      VALUES (4, '2026-09-11 00:00:00', 'service', 1, 200000.50, 'Service duplicate', 1, 2);
    `);
  }
  if (options.linkedCashOut && !options.ambiguousCash) {
    db.exec(`
      INSERT INTO kas_keluar (id, tanggal, keperluan, nominal, keterangan, cabang_id, user_id)
      VALUES (2, '2026-09-10 11:00:01', 'Retur Penjualan', 150000.25, 'Retur R-1 - Snapshot Part', 1, 2);
      INSERT INTO kas_keluar (id, tanggal, keperluan, nominal, keterangan, cabang_id, user_id)
      VALUES (3, '2026-09-10 12:00:01', 'Isi saldo wallet Snapshot Wallet', 10000, 'Penambahan saldo wallet Snapshot Wallet', 1, 2);
    `);
  }
  db.close();
  return filename;
}

const timestampFields = [
  ["cabang", "created_at"],
  ["user", "created_at"],
  ["pelanggan", "created_at"],
  ["sparepart", "created_at"],
  ["jasa_service", "created_at"],
  ["penjualan", "tanggal"],
  ["pembayaran_piutang", "tanggal"],
  ["service", "tanggal"],
  ["kas_masuk", "tanggal"],
  ["kas_keluar", "tanggal"],
  ["retur", "tanggal"],
  ["top_up", "tanggal"],
] as const;

function conversionPolicy(filename: string, options: {
  allowRounding?: boolean;
  timestampMode?: "preserve" | "utc";
  timezone?: string;
  cashOutMappings?: Array<{ sourceId: number; origin: string; targetId?: number }>;
} = {}): string {
  const policy = join(filename, "..", "policy.json");
  const fields = Object.fromEntries(
    timestampFields.map(([table, column]) => [
      `${table}.${column}`,
      { mode: options.timestampMode ?? "preserve", timezone: options.timezone ?? "Asia/Makassar" },
    ]),
  );
  writeFileSync(
    policy,
    JSON.stringify({
      version: 1,
      money: { scale: 100, rounding: "half-up", allowRounding: options.allowRounding ?? false },
      timestamps: { fields },
      cashOutMappings: options.cashOutMappings ?? [
        { sourceId: 1, origin: "manual" },
      ],
    }),
  );
  tempFiles.push(policy);
  return policy;
}

function spawnConversion(source: string, target: string, policy: string): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const child = spawn(
    process.execPath,
    [join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs"), "scripts/convert-legacy.ts", "--source", source, "--target", target, "--policy", policy],
    { cwd: process.cwd(), env: process.env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
  child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
  return new Promise((resolve) => child.on("close", (status) => resolve({ status, stdout, stderr })));
}

function spawnPackage(args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const child = spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", "npm.cmd", ...args], { cwd: process.cwd(), env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
  child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
  return new Promise((resolve) => child.on("close", (status) => resolve({ status, stdout, stderr })));
}

async function waitForStage(directory: string): Promise<boolean> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (readdirSync(directory).some((name) => name.startsWith(".migration-stage-"))) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
}

afterEach(() => {
  for (const filename of tempFiles.splice(0)) {
    rmSync(filename, { force: true });
    rmSync(join(filename, ".."), { recursive: true, force: true });
  }
});

describe("money boundary", () => {
  it("converts decimal strings to exact hundredth-rupiah integers", () => {
    expect(parseMoney("98000.25")).toBe(9800025n);
    expect(formatMoney(9800025n)).toBe("98000.25");
  });

  it("rejects non-finite, negative, and over-precise input", () => {
    expect(() => parseMoney("NaN")).toThrow();
    expect(() => parseMoney("-1")).toThrow();
    expect(() => parseMoney("1.001")).toThrow();
  });

  it("rejects trailing fractional digits in strict mode", () => {
    expect(() => parseMoney("1.000")).toThrow();
    expect(() => parseMoney("1.2300")).toThrow();
    expect(parseLegacyMoney("1.000")).toBe(100n);
    expect(parseLegacyMoney("1.2300")).toBe(123n);
  });

  it("accepts signed values only when the caller opts into profit parsing", () => {
    const parseSignedMoney = parseMoney as unknown as (
      value: string,
      options?: { allowNegative?: boolean },
    ) => bigint;

    expect(parseSignedMoney("-0.01", { allowNegative: true })).toBe(-1n);
    expect(() => parseSignedMoney("-0.01")).toThrow();
    expect(parseSignedMoney("92233720368547758.07")).toBe(9223372036854775807n);
    expect(() => parseSignedMoney("92233720368547758.08")).toThrow();
    expect(parseSignedMoney("-92233720368547758.08", { allowNegative: true })).toBe(
      -9223372036854775808n,
    );
    expect(() => parseSignedMoney("-92233720368547758.09", { allowNegative: true })).toThrow();
  });

  it("rounds legacy values only through the explicit import path", () => {
    expect(parseLegacyMoney("1.005")).toBe(101n);
    expect(() => parseMoney("1.005")).toThrow();
  });
});

describe("legacy inspection", () => {
  it("reports metadata and anomalies without exposing customer or hash values", () => {
    const filename = legacyFixture();
    const report = inspectLegacy(filename);
    const serialized = JSON.stringify(report);

    expect(Object.keys(report.rowCounts)).toHaveLength(16);
    expect(report.rowCounts.service).toBe(1);
    expect(report.enumDistributions.user.role).toEqual({ admin: 1, kasir: 1, teknisi: 1 });
    expect(report.hashFormatCounts).toEqual({ bcrypt: 1, pbkdf2: 1, scrypt: 1 });
    expect(report.foreignKeyViolations).toEqual([
      { table: "service_jasa", rowid: 2, parent: "jasa_service", fkid: 0 },
      { table: "service_sparepart", rowid: 3, parent: "sparepart", fkid: 0 },
    ]);
    expect(report.duplicateIdentifiers.sparepart).toEqual({ groups: 1, rows: 2 });
    expect(report.branchlessTechnicianIds).toEqual([3]);
    expect(report.cashLinkAmbiguities).toEqual([{ source: "service", referenceId: 1, rows: 2 }]);
    expect(report.fractionalMoneyColumns).toContainEqual({ table: "sparepart", column: "harga_beli", rows: 1 });
    expect(serialized).not.toContain("Customer PII");
    expect(serialized).not.toContain("pbkdf2:sha256:600000$hash");
  });
});

describe("legacy conversion CLI", () => {
  it("inspects every legacy table and reports duplicate installments without sensitive rows", () => {
    const report = inspectLegacyForCli(cliFixture());
    const serialized = JSON.stringify(report);
    expect(Object.keys(report.rowCounts)).toHaveLength(16);
    expect(report.rowCounts.pembayaran_piutang).toBe(2);
    expect(report.duplicateIdentifiers.pembayaran_piutang).toEqual({ groups: 1, rows: 2 });
    expect(report.hashFormatCounts).toEqual({ bcrypt: 1, pbkdf2: 1, scrypt: 1 });
    expect(report.timestampFormats.pembayaran_piutang.tanggal).toEqual({ local: 2 });
    expect(serialized).not.toContain("Snapshot Customer");
    expect(serialized).not.toContain("hash-admin");
    expect(report.blockers).toEqual(expect.arrayContaining([
      { code: "unmapped-cash-link", table: "kas_keluar", rowid: 1 },
    ]));
  });

  it("fails closed on ambiguous cash evidence before creating a target", () => {
    const source = cliFixture({ ambiguousCash: true });
    const policy = conversionPolicy(source);
    const target = join(source, "..", "converted.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /ambiguous[- ]cash[- ]link/i,
    );
    expect(() => readFileSync(target)).toThrow();
  });

  it("fails closed when cash-out rows lack exact reviewed source mappings", () => {
    const source = cliFixture({ linkedCashOut: true });
    const policy = conversionPolicy(source, { cashOutMappings: [{ sourceId: 1, origin: "manual" }] });
    const target = join(source, "..", "unmapped-cash-out.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /unmapped-cash-link.*kas_keluar.*row 2/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("does not overwrite an existing target or its sidecars", () => {
    const source = populatedLegacyFixture();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "existing-target.db");
    const targetBytes = Buffer.from("pre-existing-target");
    const walBytes = Buffer.from("pre-existing-wal");
    const shmBytes = Buffer.from("pre-existing-shm");
    writeFileSync(target, targetBytes);
    writeFileSync(`${target}-wal`, walBytes);
    writeFileSync(`${target}-shm`, shmBytes);
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /Target already exists/i,
    );
    expect(readFileSync(target)).toEqual(targetBytes);
    expect(readFileSync(`${target}-wal`)).toEqual(walBytes);
    expect(readFileSync(`${target}-shm`)).toEqual(shmBytes);
  });

  it("preserves a foreign target created while conversion is staged", async () => {
    const source = cliFixture();
    const policy = conversionPolicy(source);
    const target = join(dirname(source), "foreign-during-stage.db");
    const foreignBytes = Buffer.from("foreign-target-owned-by-another-process");
    const conversion = spawnConversion(source, target, policy);
    const staged = await waitForStage(dirname(source));
    if (staged) writeFileSync(target, foreignBytes);
    const result = await conversion;

    expect(staged).toBe(true);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/Target already exists|EEXIST/i);
    expect(readFileSync(target)).toEqual(foreignBytes);
  });

  it("rejects the operational database as a writable target", () => {
    const source = populatedLegacyFixture();
    const policy = conversionPolicy(source);
    expect(() => convertLegacyCore({
      sourcePath: source,
      targetPath: join(process.cwd(), "database", "sparepart.db"),
      policyPath: policy,
    })).toThrow(/operational legacy database/i);
  });

  it("requires a file-backed version-one policy at the conversion boundary", () => {
    const source = populatedLegacyFixture();
    const target = join(source, "..", "inline-policy.db");
    expect(() => convertLegacyCore({
      sourcePath: source,
      targetPath: target,
      policy: { version: 1 },
    })).toThrow(/reviewed policy file/i);
    expect(existsSync(target)).toBe(false);
  });

  it("rejects a reviewed policy with a non-one version", () => {
    const source = populatedLegacyFixture();
    const policy = conversionPolicy(source);
    const contents = JSON.parse(readFileSync(policy, "utf8")) as { version: number };
    contents.version = 2;
    writeFileSync(policy, JSON.stringify(contents));
    const target = join(source, "..", "unsupported-policy.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /Policy version 1 is required/i,
    );
  });

  it("fails closed on an orphan foreign-key row", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.pragma("foreign_keys = OFF");
    db.prepare("UPDATE service_sparepart SET sparepart_id = ? WHERE id = 1").run(999);
    db.close();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "orphan.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /foreign-key-violation.*service_sparepart.*row 1/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("fails closed on a branchless non-admin", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.prepare("UPDATE user SET cabang_id = NULL WHERE id = 2").run();
    db.close();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "branchless.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /branchless-non-admin.*user.*row 2/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("fails closed on a normalized sparepart collision", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.exec("INSERT INTO sparepart (id, kode, nama, harga_beli, harga_jual, stok, cabang_id, created_at) VALUES (2, ' SP-1 ', 'Duplicate', 1, 1, 1, 1, '2026-09-10 08:00:00')");
    db.close();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "collision.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /normalized-collision.*sparepart.*row 1/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("fails closed on an unknown enum value", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.prepare("UPDATE service SET status = ? WHERE id = 1").run("unknown");
    db.close();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "enum.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /unknown-enum.*service.*row 1/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("copies and converts an accepted fixture without changing the source", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const sourceDb = new Database(source);
    sourceDb.exec("UPDATE kas_keluar SET keperluan = 'Unrelated', keterangan = 'No source clue' WHERE id IN (2, 3)");
    sourceDb.close();
    const target = join(source, "..", "converted.db");
    const before = readFileSync(source);
    const summary = convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });

    expect(summary.rowCounts).toMatchObject({ cabang: 1, user: 3, pembayaran_piutang: 2, retur: 1, top_up: 1 });
    expect(summary.linkedCashIn).toBe(1);
    expect(summary.linkedCashOut).toBe(2);
    expect(readFileSync(source)).toEqual(before);
    expect(existsSync(target)).toBe(true);

    const reconciled = reconcileLegacy(source, target, policy);
    expect(reconciled.rowCounts).toEqual(summary.rowCounts);

    const db = new Database(target, { readonly: true, fileMustExist: true });
    expect(db.prepare("SELECT nominal, biaya_admin, total_bayar FROM top_up WHERE id = 1").get()).toEqual({
      nominal: 10000000,
      biaya_admin: 400000,
      total_bayar: 10200000,
    });
    expect(db.prepare("SELECT id, nominal FROM pembayaran_piutang ORDER BY id").all()).toEqual([
      { id: 1, nominal: 2500050 },
      { id: 2, nominal: 2500050 },
    ]);
    expect(db.prepare("SELECT origin, service_id FROM kas_masuk WHERE id = 2").get()).toEqual({
      origin: "service",
      service_id: 1,
    });
    expect(db.prepare("SELECT origin, return_id FROM kas_keluar WHERE id = 2").get()).toEqual({
      origin: "return",
      return_id: 1,
    });
    expect(db.prepare("SELECT origin, wallet_id FROM kas_keluar WHERE id = 3").get()).toEqual({
      origin: "wallet_refill",
      wallet_id: 1,
    });
    expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    db.close();
  });

  it("converts to the full migration chain without changing legacy snapshots", () => {
    const source = cliFixture();
    const policy = conversionPolicy(source);
    const target = join(dirname(source), "latest.db");
    const before = readFileSync(source);
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const fresh = new Database(join(dirname(source), "fresh-latest.db"));
    const converted = new Database(target, { readonly: true });
    try {
      const migrations = readdirSync(join(process.cwd(), "prisma", "migrations"), { withFileTypes: true })
        .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
      for (const migration of migrations) {
        fresh.exec(readFileSync(join(process.cwd(), "prisma", "migrations", migration, "migration.sql"), "utf8"));
      }
      const schema = "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name";
      expect(converted.prepare(schema).all()).toEqual(fresh.prepare(schema).all());
      expect(converted.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(readFileSync(source)).toEqual(before);
      expect(reconcileLegacy(source, target, policy).rowCounts.penjualan).toBe(1);
    } finally {
      converted.close();
      fresh.close();
    }
  });
  it("links a payment cash row only when the sale has one matching installment", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.exec(`
      INSERT INTO kas_masuk (id, tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id)
      VALUES (2, '2026-09-10 09:00:00', 'piutang', 1, 25000.50, 'Payment', 1, 2);
    `);
    db.close();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "converted-payment.db");
    const summary = convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    expect(summary.linkedCashIn).toBe(1);
    const converted = new Database(target, { readonly: true, fileMustExist: true });
    expect(converted.prepare("SELECT origin, payment_id FROM kas_masuk WHERE id = 2").get()).toEqual({
      origin: "payment",
      payment_id: 1,
    });
    converted.close();
  });

  it("atomically claims one target when conversion processes race", async () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const target = join(source, "..", "raced-target.db");
    const results = await Promise.all([
      spawnConversion(source, target, policy),
      spawnConversion(source, target, policy),
      spawnConversion(source, target, policy),
      spawnConversion(source, target, policy),
    ]);

    expect(results.filter((result) => result.status === 0)).toHaveLength(1);
    expect(results.filter((result) => result.status !== 0)).toHaveLength(3);
    expect(results.filter((result) => /Target already exists|EEXIST/i.test(result.stderr))).toHaveLength(3);

    const converted = new Database(target, { readonly: true, fileMustExist: true });
    expect(converted.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(converted.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    converted.close();
  });

  it("runs all package CLI commands against disposable file-backed databases", async () => {
    const source = populatedLegacyFixture();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "package-cli-target.db");
    const inspected = await spawnPackage(["run", "db:inspect", "--", "--source", source]);
    expect(inspected.status).toBe(0);
    expect(inspected.stdout).not.toContain("Snapshot Customer");
    const converted = await spawnPackage(["run", "db:convert", "--", "--source", source, "--target", target, "--policy", policy]);
    expect(converted.status).toBe(0);
    const reconciled = await spawnPackage(["run", "db:reconcile", "--", "--source", source, "--target", target, "--policy", policy]);
    expect(reconciled.status).toBe(0);
    const missingPolicy = await spawnPackage(["run", "db:reconcile", "--", "--source", source, "--target", target]);
    expect(missingPolicy.status).not.toBe(0);
    expect(missingPolicy.stderr).toMatch(/--policy is required/i);
  }, 15_000);

  it("rejects policyless reconciliation at the public boundary", () => {
    const source = cliFixture();
    const policy = conversionPolicy(source);
    const target = join(dirname(source), "policyless-reconcile.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const reconcileWithoutPolicy = reconcileLegacy as unknown as (sourcePath: string, targetPath: string) => unknown;
    expect(() => reconcileWithoutPolicy(source, target)).toThrow(/reviewed policy file/i);
  });

  it("rejects an impossible calendar timestamp before copying", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.prepare("UPDATE service SET tanggal = ? WHERE id = 1").run("2026-02-30 01:02:03");
    db.close();
    const policy = conversionPolicy(source);
    const target = join(source, "..", "invalid-date.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /invalid-timestamp.*service.*row 1/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("rejects an ambiguous local timestamp under UTC normalization", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.prepare("UPDATE service SET tanggal = ? WHERE id = 1").run("2026-11-01 01:30:00");
    db.close();
    const policy = conversionPolicy(source, { timestampMode: "utc", timezone: "America/New_York" });
    const target = join(source, "..", "ambiguous-date.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /ambiguous-timestamp.*service.*row 1/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("normalizes reviewed local midnight to a deterministic UTC instant", () => {
    const source = populatedLegacyFixture();
    const db = new Database(source);
    db.prepare("UPDATE service SET tanggal = ? WHERE id = 1").run("2026-09-11 00:00:00");
    db.close();
    const policy = conversionPolicy(source, { timestampMode: "utc", timezone: "Asia/Makassar" });
    const target = join(source, "..", "utc-midnight.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const converted = new Database(target, { readonly: true, fileMustExist: true });
    expect(converted.prepare("SELECT tanggal FROM service WHERE id = 1").get()).toEqual({
      tanggal: "2026-09-10T16:00:00.000Z",
    });
    converted.close();
  });

  it("requires an explicit per-field timestamp policy", () => {
    const source = populatedLegacyFixture();
    const policy = conversionPolicy(source);
    const contents = JSON.parse(readFileSync(policy, "utf8")) as { timestamps: { fields: Record<string, unknown> } };
    delete contents.timestamps.fields["service.tanggal"];
    writeFileSync(policy, JSON.stringify(contents));
    const target = join(source, "..", "missing-time-policy.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /per-field timestamp policy/i,
    );
  });

  it("rejects a non-IANA timestamp timezone", () => {
    const source = populatedLegacyFixture();
    const policy = conversionPolicy(source, { timezone: "Not/AZone" });
    const target = join(source, "..", "invalid-timezone.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /IANA timezone/i,
    );
  });

  it("writes exact approved half-up values for positive and signed money", () => {
    const source = populatedLegacyFixture({ halfCase: true });
    const policy = conversionPolicy(source, { allowRounding: true });
    const target = join(source, "..", "rounded.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const converted = new Database(target, { readonly: true, fileMustExist: true });
    expect(converted.prepare("SELECT harga_beli FROM sparepart WHERE id = 1").get()).toEqual({ harga_beli: 101 });
    expect(converted.prepare("SELECT harga FROM jasa_service WHERE id = 1").get()).toEqual({ harga: 101 });
    expect(converted.prepare("SELECT laba FROM penjualan WHERE id = 1").get()).toEqual({ laba: -101 });
    converted.close();
  });

  it("keeps higher precision blocked without explicit rounding approval", () => {
    const source = populatedLegacyFixture({ halfCase: true });
    const policy = conversionPolicy(source);
    const target = join(source, "..", "unapproved-rounding.db");
    expect(() => convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy })).toThrow(
      /unapproved-money-precision/i,
    );
    expect(existsSync(target)).toBe(false);
  });

  it("produces identical target contents for two approved conversions", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const first = join(source, "..", "deterministic-one.db");
    const second = join(source, "..", "deterministic-two.db");
    const firstSummary = convertLegacy({ sourcePath: source, targetPath: first, policyPath: policy });
    const secondSummary = convertLegacy({ sourcePath: source, targetPath: second, policyPath: policy });
    expect(firstSummary.targetSha256).toBe(secondSummary.targetSha256);
  });

  it("reconcile rejects a corrupted normalized key", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const target = join(source, "..", "corrupt-normalized.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const db = new Database(target);
    db.prepare("UPDATE sparepart SET kode_normalized = ? WHERE id = 1").run("wrong");
    db.close();
    expect(() => reconcileLegacy(source, target, policy)).toThrow(/normalized key/i);
  });

  it("reconcile rejects corruption in a new integrity table", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const target = join(source, "..", "corrupt-integrity-table.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const db = new Database(target);
    db.prepare("INSERT INTO nota_sequence (branch_id, prefix, business_date, value) VALUES (?, ?, ?, ?)").run(1, "J", "2026-09-10", 1);
    db.close();
    expect(() => reconcileLegacy(source, target, policy)).toThrow(/integrity table/i);
  });

  it("reconcile rejects corrupted exact money", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const target = join(dirname(source), "corrupt-money.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const db = new Database(target);
    db.prepare("UPDATE sparepart SET harga_beli = ? WHERE id = 1").run(99999999);
    db.close();
    expect(() => reconcileLegacy(source, target, policy)).toThrow();
  });

  it("reconcile rejects corrupted initial payment", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const target = join(dirname(source), "corrupt-initial-payment.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const db = new Database(target);
    db.prepare("UPDATE penjualan SET initial_payment = initial_payment + 1 WHERE id = 1").run();
    db.close();
    expect(() => reconcileLegacy(source, target, policy)).toThrow();
  });

  it("reconcile rejects corrupted direct cash identities", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const target = join(dirname(source), "corrupt-direct-links.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const db = new Database(target);
    db.prepare("UPDATE kas_keluar SET origin = 'manual', return_id = NULL WHERE id = 2").run();
    db.prepare("UPDATE kas_masuk SET origin = 'manual', service_id = NULL WHERE id = 2").run();
    db.close();
    expect(() => reconcileLegacy(source, target, policy)).toThrow(/direct cash link/i);
  });

  it("reconcile rejects a branch/date aggregate mutation", () => {
    const source = cliFixture({ linkedCash: true, linkedCashOut: true });
    const policy = conversionPolicy(source, {
      cashOutMappings: [
        { sourceId: 1, origin: "manual" },
        { sourceId: 2, origin: "return", targetId: 1 },
        { sourceId: 3, origin: "wallet_refill", targetId: 1 },
      ],
    });
    const target = join(dirname(source), "corrupt-branch-date.db");
    convertLegacy({ sourcePath: source, targetPath: target, policyPath: policy });
    const db = new Database(target);
    db.prepare("UPDATE kas_masuk SET tanggal = ? WHERE id = 2").run("2026-09-12 08:00:01");
    db.close();
    expect(() => reconcileLegacy(source, target, policy)).toThrow();
  }, 15_000);
});

describe("target schema", () => {
  it("creates all legacy tables plus integrity tables with 64-bit money columns", () => {
    const filename = freshTargetFixture();
    const db = new Database(filename, { readonly: true, fileMustExist: true });
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE ? ORDER BY name").all("table", "sqlite_%") as Array<{ name: string }>).map((row) => row.name);
    const sparepartColumns = db.prepare("PRAGMA table_info(sparepart)").all() as Array<{ name: string; type: string }>;
    const cashColumns = db.prepare("PRAGMA table_info(kas_masuk)").all() as Array<{ name: string; type: string }>;

    expect(tables).toHaveLength(18);
    expect(tables).toContain("nota_sequence");
    expect(tables).toContain("mutation_request");
    expect(sparepartColumns.find((column) => column.name === "harga_beli")?.type).toBe("BIGINT");
    expect(cashColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["origin", "sale_id", "service_id", "top_up_id", "payment_id"]),
    );
    expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    db.close();
  });

  it("rejects an empty file database URL", () => {
    expect(() => resolveDatabaseUrl("file:")).toThrow("DATABASE_URL must name a database file");
    expect(() => resolveDatabaseUrl("file:  ")).toThrow("DATABASE_URL must name a database file");
    expect(resolveDatabaseUrl(":memory:")).toBe(":memory:");
    expect(resolveDatabaseUrl("file::memory:")).toBe(":memory:");
  });

  it("requires unresolved cash rows to have no typed source links", () => {
    const filename = freshTargetFixture();
    const db = new Database(filename);
    db.exec(`
      INSERT INTO cabang (id, nama, nama_normalized) VALUES (1, 'Branch', 'branch');
      INSERT INTO user (id, username, password, nama_lengkap, role, cabang_id) VALUES (1, 'admin', 'hash', 'Admin', 'admin', 1);
      INSERT INTO sparepart (id, kode, nama, harga_beli, harga_jual, stok, cabang_id, kode_normalized) VALUES (1, 'X-1', 'Part', 100, 150, 1, 1, 'x-1');
      INSERT INTO wallet (id, nama, stok_saldo, biaya_admin_default, cabang_id, nama_normalized) VALUES (1, 'Wallet', 1000, 10, 1, 'wallet');
      INSERT INTO penjualan (id, no_nota, total, diskon, laba, status_pembayaran, dibayar, sisa, cabang_id, user_id, status, initial_payment) VALUES (1, 'J-1', 100, 0, 0, 'lunas', 100, 0, 1, 1, 'selesai', 100);
      INSERT INTO retur (id, no_retur, tipe, sparepart_id, jumlah, nominal, cabang_id, user_id) VALUES (1, 'R-1', 'pelanggan', 1, 1, 100, 1, 1);
    `);

    try {
      expect(() => db.prepare(`
        INSERT INTO kas_masuk (sumber, referensi_id, nominal, cabang_id, user_id, origin, sale_id)
        VALUES ('legacy', 1, 100, 1, 1, 'legacy_unresolved', 1)
      `).run()).toThrow();
      expect(() => db.prepare(`
        INSERT INTO kas_keluar (keperluan, nominal, cabang_id, user_id, origin, wallet_id)
        VALUES ('legacy', 100, 1, 1, 'legacy_unresolved', 1)
      `).run()).toThrow();
    } finally {
      db.close();
    }
  });

  it("migrates a populated fixture while preserving all legacy rows and exact money", () => {
    const source = populatedLegacyFixture();
    const target = migratePopulatedLegacyFixture(source);
    const db = new Database(target, { readonly: true, fileMustExist: true });
    const counts = Object.fromEntries(
      LEGACY_TABLES.map((table) => [
        table,
        Number((db.prepare(`SELECT count(*) AS count FROM "${table}"`).get() as { count: number }).count),
      ]),
    );

    expect(counts).toEqual({
      cabang: 1,
      user: 3,
      pelanggan: 1,
      sparepart: 1,
      jasa_service: 1,
      wallet: 1,
      penjualan: 1,
      penjualan_item: 1,
      pembayaran_piutang: 1,
      service: 1,
      service_sparepart: 1,
      service_jasa: 1,
      kas_masuk: 1,
      kas_keluar: 1,
      retur: 1,
      top_up: 1,
    });
    expect(db.prepare("SELECT id, nama FROM pelanggan WHERE id = 1").get()).toEqual({
      id: 1,
      nama: "Snapshot Customer",
    });
    expect(db.prepare("SELECT id, pelanggan, no_hp, kerusakan FROM service WHERE id = 1").get()).toEqual({
      id: 1,
      pelanggan: "Snapshot Customer",
      no_hp: "0800",
      kerusakan: "Broken screen",
    });
    expect(db.prepare("SELECT id, no_nota, pelanggan FROM penjualan WHERE id = 1").get()).toEqual({
      id: 1,
      no_nota: "J-1",
      pelanggan: "Snapshot Customer",
    });
    expect(db.prepare("SELECT typeof(harga_beli) AS storage, harga_beli FROM sparepart WHERE id = 1").get()).toEqual({
      storage: "integer",
      harga_beli: 9800025,
    });
    expect(db.prepare("SELECT initial_payment FROM penjualan WHERE id = 1").get()).toEqual({
      initial_payment: 7500000,
    });
    expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });

    const itemForeignKeys = db.prepare("PRAGMA foreign_key_list(penjualan_item)").all() as Array<Record<string, unknown>>;
    expect(itemForeignKeys).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ table: "penjualan", from: "penjualan_id", to: "id" }),
        expect.objectContaining({ table: "sparepart", from: "sparepart_id", to: "id" }),
      ]),
    );
    const cashInForeignKeys = db.prepare("PRAGMA foreign_key_list(kas_masuk)").all() as Array<Record<string, unknown>>;
    expect(cashInForeignKeys.map((foreignKey) => foreignKey.table)).toEqual(
      expect.arrayContaining(["penjualan", "service", "top_up", "pembayaran_piutang"]),
    );
    const cashOutForeignKeys = db.prepare("PRAGMA foreign_key_list(kas_keluar)").all() as Array<Record<string, unknown>>;
    expect(cashOutForeignKeys.map((foreignKey) => foreignKey.table)).toEqual(
      expect.arrayContaining(["retur", "wallet"]),
    );
    expect(() => db.prepare("DELETE FROM cabang WHERE id = 1").run()).toThrow();
    expect(() => db.prepare("UPDATE sparepart SET stok = -1 WHERE id = 1").run()).toThrow();
    expect(() => db.prepare(`
      INSERT INTO sparepart (id, kode, nama, harga_beli, harga_jual, stok, cabang_id, kode_normalized)
      VALUES (2, ' SP-1 ', 'Duplicate', 1, 1, 1, 1, 'sp-1')
    `).run()).toThrow();
    expect(() => db.prepare(`
      INSERT INTO penjualan (id, no_nota, total, diskon, laba, status_pembayaran, dibayar, sisa, cabang_id, user_id, status, initial_payment)
      VALUES (2, 'J-1', 1, 0, 0, 'lunas', 1, 0, 1, 2, 'selesai', 1)
    `).run()).toThrow();
    db.close();
    expect(() => verifyConvertedMoney(source, target)).not.toThrow();
  });

  it("fails closed when SQLite float conversion mis-rounds half cases and signed profit", () => {
    const source = populatedLegacyFixture({ halfCase: true });
    const target = migratePopulatedLegacyFixture(source);
    const db = new Database(target, { readonly: true, fileMustExist: true });
    expect(db.prepare("SELECT harga_beli FROM sparepart WHERE id = 1").get()).toEqual({ harga_beli: 100 });
    expect(db.prepare("SELECT harga FROM jasa_service WHERE id = 1").get()).toEqual({ harga: 100 });
    expect(db.prepare("SELECT laba FROM penjualan WHERE id = 1").get()).toEqual({ laba: -100 });
    db.close();
    expect(parseLegacyMoney("1.005")).toBe(101n);
    expect(parseLegacyMoney("-1.005", { allowNegative: true })).toBe(-101n);
    expect(() => verifyConvertedMoney(source, target)).toThrow(/jasa_service\.harga/);
  });

  it("fails closed when a populated source value is outside signed 64-bit bounds", () => {
    const source = populatedLegacyFixture({ boundsCase: true });
    const target = migratePopulatedLegacyFixture(source);
    expect(() => verifyConvertedMoney(source, target)).toThrow(/outside SQLite INTEGER range/);
  });

  it("connects through the shared Prisma SQLite adapter using the required URL", async () => {
    const source = populatedLegacyFixture();
    const filename = migratePopulatedLegacyFixture(source);
    process.env.DATABASE_URL = `file:${filename}`;
    const { prisma } = await import("../lib/server/db");

    await prisma.$connect();
    await expect(prisma.cabang.count()).resolves.toBe(1);
    const sale = await prisma.penjualan.findUnique({
      where: { id: 1 },
      include: { items: true },
    });
    expect(sale?.items).toHaveLength(1);
    expect(sale?.items[0]?.sparepartId).toBe(1);
    await prisma.$disconnect();
  });
});
