import Database from "better-sqlite3";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

const root = process.cwd();
const migrationsRoot = join(root, "prisma", "migrations");

export type WorkerJob = {
  command:
    | "sale"
    | "repair"
    | "completeRepair"
    | "payRepair"
    | "topup"
    | "payment"
    | "return"
    | "manualDebt";
  actor: { id: number; role: "admin" | "teknisi"; branchId: number | null };
  input: unknown;
};

export type WorkerResponse =
  | { ok: true; result: unknown }
  | { ok: false; error: { name?: string; status?: number; code?: string; message: string } };

export function applyFullSchema(filename: string): void {
  if (existsSync(filename)) rmSync(filename, { force: true });
  const db = new Database(filename);
  try {
    const directories = readdirSync(migrationsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const directory of directories) {
      const sql = readFileSync(join(migrationsRoot, directory, "migration.sql"), "utf8");
      db.exec(sql);
    }
    db.pragma("journal_mode = WAL");
    db.pragma("busy_timeout = 5000");
  } finally {
    db.close();
  }
}

export function clearDatabase(filename: string): void {
  const db = new Database(filename);
  try {
    db.pragma("foreign_keys = OFF");
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    for (const { name } of tables) {
      const quoted = name.replaceAll('"', '""');
      db.prepare('DELETE FROM "' + quoted + '"').run();
    }
    try {
      db.prepare("DELETE FROM sqlite_sequence").run();
    } catch {
      // SQLite omits sqlite_sequence when no AUTOINCREMENT table exists.
    }
    db.pragma("foreign_keys = ON");
  } finally {
    db.close();
  }
}

export function removeDatabase(filename: string): void {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      rmSync(filename + suffix, { force: true });
    } catch {
      // Test cleanup is best effort after a child process exits.
    }
  }
}

function workerPath(): string {
  return resolve(root, "tests", "domain-worker.ts");
}

export function runDomainWorker(filename: string, job: WorkerJob): Promise<WorkerResponse> {
  return new Promise((resolveResult, reject) => {
    const child = spawn(
      process.execPath,
      [resolve(root, "node_modules", "tsx", "dist", "cli.mjs"), workerPath()],
      {
        cwd: root,
        env: {
          ...process.env,
          DATABASE_URL: "file:" + filename,
          AUTH_SECRET: "a".repeat(32),
          NEXTAUTH_URL: "http://service.test",
          DOMAIN_JOB: JSON.stringify(job),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer | string) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer | string) => { stderr += chunk.toString(); });
    child.once("error", reject);
    child.once("close", (code) => {
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
      const line = lines.at(-1);
      if (!line) {
        reject(new Error("domain worker produced no response (exit " + code + "): " + stderr.trim()));
        return;
      }
      try {
        resolveResult(JSON.parse(line) as WorkerResponse);
      } catch (error) {
        reject(new Error("domain worker response was not JSON: " + line + " stderr=" + stderr.trim(), { cause: error }));
      }
    });
  });
}
