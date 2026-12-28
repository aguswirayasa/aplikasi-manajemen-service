import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

export type RestoreArgs = { sourcePath: string; backupPath: string; targetPath: string };
type DatabaseInspection = {
  integrity: "ok";
  foreignKeyViolations: number;
  schema: Array<{ name: string; sql: string }>;
  rowCounts: Record<string, number>;
  dataDigest: string;
};

function digestValue(value: unknown): string {
  if (value === null) return "null;";
  if (typeof value === "bigint") return "integer:" + value + ";";
  if (typeof value === "number") return "number:" + value + ";";
  if (typeof value === "string") return "text:" + Buffer.byteLength(value) + ":" + value + ";";
  if (Buffer.isBuffer(value)) return "blob:" + value.length + ":" + value.toString("hex") + ";";
  throw new Error("Unsupported SQLite value while hashing restored data");
}

function argument(args: string[], name: string): string {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  if (!value || value.startsWith("--")) throw new Error(name + " is required");
  return value;
}

function databasePath(value: string): string {
  const raw = value.replace(/^file:/, "");
  if (!raw) throw new Error("Database path must name a file");
  return resolve(raw);
}

export function parseRestoreArgs(args: string[] = process.argv.slice(2)): RestoreArgs {
  const configured = process.env.DATABASE_URL?.trim();
  const source = args.includes("--source") ? argument(args, "--source") : configured;
  if (!source) throw new Error("--source or DATABASE_URL is required");
  return {
    sourcePath: databasePath(source),
    backupPath: databasePath(argument(args, "--backup")),
    targetPath: databasePath(argument(args, "--target")),
  };
}

function key(value: string): string {
  const absolute = isAbsolute(value) ? value : resolve(value);
  return process.platform === "win32" ? absolute.toLocaleLowerCase("en-US") : absolute;
}

function validatePaths(args: RestoreArgs): void {
  const paths = [args.sourcePath, args.backupPath, args.targetPath].map(key);
  if (new Set(paths).size !== paths.length) throw new Error("Source, backup, and target paths must be different");
  if (!existsSync(args.sourcePath)) throw new Error("Source database does not exist");
  if (existsSync(args.backupPath)) throw new Error("Backup destination already exists");
  if (existsSync(args.targetPath)) throw new Error("Restore target already exists");
}

function inspect(filename: string): DatabaseInspection {
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma("integrity_check") as Array<{ integrity_check: string }>;
    if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") throw new Error("SQLite integrity check failed");
    const foreignKeys = db.pragma("foreign_key_check") as unknown[];
    if (foreignKeys.length) throw new Error("SQLite foreign key check failed");
    const schema = db.prepare(
      "SELECT name, COALESCE(sql, '') AS sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','index','trigger','view') ORDER BY type, name",
    ).all() as Array<{ name: string; sql: string }>;
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all() as Array<{ name: string }>;
    const rowCounts: Record<string, number> = {};
    const dataHash = createHash("sha256");
    for (const table of tables) {
      const quoted = table.name.replaceAll('"', '""');
      const row = db.prepare('SELECT COUNT(*) AS count FROM "' + quoted + '"').get() as { count: number | bigint };
      rowCounts[table.name] = Number(row.count);
      const columns = db.prepare('PRAGMA table_info("' + quoted + '")').all() as Array<{ name: string }>;
      const names = columns.map((column) => column.name);
      const selection = names.map((name) => '"' + name.replaceAll('"', '""') + '"').join(", ");
      dataHash.update("table:" + table.name + ";columns:" + JSON.stringify(names) + ";");
      const rows = db.prepare('SELECT ' + selection + ' FROM "' + quoted + '" ORDER BY ' + selection).safeIntegers(true);
      for (const valueRow of rows.iterate() as Iterable<Record<string, unknown>>) {
        for (const name of names) dataHash.update(digestValue(valueRow[name]));
        dataHash.update("row-end;");
      }
    }
    return { integrity: "ok", foreignKeyViolations: 0, schema, rowCounts, dataDigest: dataHash.digest("hex") };
  } finally {
    db.close();
  }
}

function checksum(filename: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filename);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

export async function runRestoreCheck(args: RestoreArgs) {
  validatePaths(args);
  const startedAt = Date.now();
  const sourceInspection = inspect(args.sourcePath);
  const source = new Database(args.sourcePath, { fileMustExist: true });
  try {
    await source.backup(args.backupPath);
  } finally {
    source.close();
  }
  const backupInspection = inspect(args.backupPath);
  const backup = new Database(args.backupPath, { fileMustExist: true });
  try {
    await backup.backup(args.targetPath);
  } finally {
    backup.close();
  }
  const targetInspection = inspect(args.targetPath);
  const expected = JSON.stringify(sourceInspection);
  if (JSON.stringify(backupInspection) !== expected || JSON.stringify(targetInspection) !== expected) {
    throw new Error("Backup or restored database does not match source schema, row counts, or values");
  }
  const [sourceChecksum, backupChecksum, targetChecksum] = await Promise.all([
    checksum(args.sourcePath), checksum(args.backupPath), checksum(args.targetPath),
  ]);
  if (backupChecksum !== targetChecksum) throw new Error("Restored database file checksum does not match backup");
  return {
    status: "ok",
    elapsedMs: Date.now() - startedAt,
    sourceChecksum,
    backupChecksum,
    targetChecksum,
    dataDigest: sourceInspection.dataDigest,
    tables: sourceInspection.rowCounts,
  };
}

async function main(): Promise<void> {
  try {
    process.stdout.write(JSON.stringify(await runRestoreCheck(parseRestoreArgs()), null, 2) + "\n");
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : "Restore check failed") + "\n");
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith("restore-check.ts")) void main();
