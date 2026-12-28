// Task 1 — seal the authoritative legacy source via SQLite online backup.
// Run: node database/cutover/seal-source.cjs
const Database = require("better-sqlite3");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SRC = path.resolve("database/sparepart.db");
const RUN = path.resolve("database/cutover/20260914-01");
const OUT = path.join(RUN, "source.db");

function sha256(p) {
  return createHash("sha256").update(fs.readFileSync(p)).digest("hex").toUpperCase();
}

if (fs.existsSync(OUT)) {
  console.error("REFUSE: destination exists: " + OUT);
  process.exit(1);
}
for (const s of ["-wal", "-shm"]) {
  if (fs.existsSync(SRC + s)) console.log("sidecar present: " + SRC + s);
}

const before = sha256(SRC);
const srcSize = fs.statSync(SRC).size;

(async () => {
  const db = new Database(SRC, { readonly: true, fileMustExist: true });
  await db.backup(OUT);
  db.close();

  const after = sha256(SRC);
  if (after !== before) {
    console.error("REFUSE: source changed during backup");
    process.exit(1);
  }

  const snap = new Database(OUT, { readonly: true, fileMustExist: true });
  const integrity = snap.pragma("integrity_check").map((r) => r.integrity_check);
  const fk = snap.pragma("foreign_key_check");
  const tables = snap
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name);
  const counts = {};
  for (const t of tables) counts[t] = Number(snap.prepare('SELECT count(*) c FROM "' + t + '"').get().c);
  snap.close();

  const identity = {
    sourcePath: SRC,
    sourceBytes: srcSize,
    sourceSha256: before,
    snapshotPath: OUT,
    snapshotBytes: fs.statSync(OUT).size,
    snapshotSha256: sha256(OUT),
    sidecarsPresent: ["-wal", "-shm"].filter((s) => fs.existsSync(SRC + s)),
    integrityCheck: integrity,
    foreignKeyViolations: fk.length,
    tables,
    rowCounts: counts,
    sealedAt: new Date().toISOString(),
    sourceUnchangedAfterSeal: sha256(SRC) === before,
  };
  fs.writeFileSync(path.join(RUN, "source-identity.json"), JSON.stringify(identity, null, 2) + "\n");
  console.log(
    JSON.stringify(
      {
        sourceSha256: before,
        snapshotSha256: identity.snapshotSha256,
        tables: tables.length,
        fkViolations: fk.length,
        integrity: integrity[0],
      },
      null,
      2,
    ),
  );
})();
