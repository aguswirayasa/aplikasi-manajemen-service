import { isAbsolute, resolve } from "node:path";

/**
 * Resolve the SQLite URL once at the runtime boundary.
 *
 * In-memory databases are intentionally opt-in for tests. In particular,
 * `file:` is not an in-memory alias: it is an invalid empty file path and
 * must fail closed instead of silently creating an isolated database.
 */
export function resolveDatabaseUrl(configured = process.env.DATABASE_URL?.trim()): string {
  const value = configured?.trim();
  if (!value) throw new Error("DATABASE_URL is required");

  if (value === ":memory:" || value === "file::memory:") {
    return ":memory:";
  }

  const path = value.replace(/^file:/, "");
  if (!path) throw new Error("DATABASE_URL must name a database file");

  return `file:${isAbsolute(path) ? path : resolve(path)}`;
}
