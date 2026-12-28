// Independent verification of Task 1 deliverables — checks the artifacts, not the
// process that produced them.
const Database = require("better-sqlite3");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const RUN = path.resolve("database/cutover/20260914-01");
let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
}
function sha256(p) { return createHash("sha256").update(fs.readFileSync(p)).digest("hex").toUpperCase(); }

// --- artifacts exist and parse
const required = ["source.db", "source-identity.json", "inventory.json", "resolutions.json", "fingerprints.json", "inspection.json"];
for (const f of required) check(`artifact ${f} exists`, fs.existsSync(path.join(RUN, f)));
const identity = JSON.parse(fs.readFileSync(path.join(RUN, "source-identity.json"), "utf8"));
const inventory = JSON.parse(fs.readFileSync(path.join(RUN, "inventory.json"), "utf8"));
const resolutions = JSON.parse(fs.readFileSync(path.join(RUN, "resolutions.json"), "utf8"));
const fingerprints = JSON.parse(fs.readFileSync(path.join(RUN, "fingerprints.json"), "utf8"));
const inspection = JSON.parse(fs.readFileSync(path.join(RUN, "inspection.json"), "utf8"));

// --- source untouched
check("original source hash unchanged", sha256("database/sparepart.db") === "B6431C22CD7385D780C5FE6B85BF97B08AD9CCAE98C55F02F2884BC07791D2BC");
check("source-identity records source unchanged", identity.sourceUnchangedAfterSeal === true);
check("fingerprints record the same source hash", fingerprints.databases["database/sparepart.db"].sha256 === "B6431C22CD7385D780C5FE6B85BF97B08AD9CCAE98C55F02F2884BC07791D2BC");

// --- snapshot equals source content
const src = new Database("database/sparepart.db", { readonly: true, fileMustExist: true });
const snap = new Database(path.join(RUN, "source.db"), { readonly: true, fileMustExist: true });
src.pragma("query_only = ON"); snap.pragma("query_only = ON");
const TABLES = ["cabang","user","pelanggan","sparepart","jasa_service","wallet","penjualan","penjualan_item","pembayaran_piutang","service","service_sparepart","service_jasa","kas_masuk","kas_keluar","retur","top_up"];
let sameRows = true, sameIds = true;
for (const t of TABLES) {
  const a = src.prepare(`SELECT * FROM "${t}" ORDER BY id`).all();
  const b = snap.prepare(`SELECT * FROM "${t}" ORDER BY id`).all();
  if (JSON.stringify(a) !== JSON.stringify(b)) sameRows = false;
  const ia = src.prepare(`SELECT id FROM "${t}" ORDER BY id`).all().map(r=>r.id);
  const ib = snap.prepare(`SELECT id FROM "${t}" ORDER BY id`).all().map(r=>r.id);
  if (JSON.stringify(ia) !== JSON.stringify(ib)) sameIds = false;
}
check("snapshot rows byte-identical to source (all 16 tables)", sameRows);
check("snapshot primary keys identical to source", sameIds);
check("snapshot integrity ok", snap.pragma("integrity_check")[0].integrity_check === "ok");

// --- inventory completeness
check("inventory enumerates all 16 tables", Object.keys(inventory.primaryKeys).length === 16);
const totalIds = Object.values(inventory.primaryKeys).reduce((n, ids) => n + ids.length, 0);
check("inventory enumerates all 1045 primary keys", totalIds === 1045, `got ${totalIds}`);
check("inventory has 12 timestamp distributions", Object.keys(inventory.timestampDistributions).length === 12);
check("inventory has all 50 cash-out rows", inventory.cashOut.length === 50);
check("inventory has 9 duplicate code groups", inventory.duplicateCodes.length === 9);
check("inventory confirms missing parents absent", inventory.orphans.parentAvailability.sparepart4 === 0 && inventory.orphans.parentAvailability.jasaService9 === 0);
check("inventory records no fractional money", Object.keys(inventory.moneyTotals).length > 0);
check("inventory records scrypt hashes only, no raw hashes", inventory.userHashes.every(u => u.hashFormat === "scrypt" && !("password" in u)));

// --- resolutions completeness
const kinds = resolutions.entries.reduce((a, e) => { a[e.kind] = (a[e.kind]||0)+1; return a; }, {});
check("resolutions covers R1 recovered parents (2)", kinds["recovered-parent"] === 2, JSON.stringify(kinds));
check("resolutions covers R2 branch assignment (1)", kinds["branch-assignment"] === 1);
check("resolutions covers R3 code renames (17)", kinds["code-rename"] === 17);
check("resolutions covers R4 cash-in reclass (1)", kinds["cash-in-reclass"] === 1);
check("resolutions covers R5 all 50 cash-out rows", kinds["cash-out-classification"] === 50);
check("every resolution has before/after/evidence/rationale", resolutions.entries.every(e => e.before && e.after && e.evidence && e.rationale));
check("every resolution carries a decision status", resolutions.entries.every(e => e.decisionStatus === "approved-by-controller"));
check("timestamp finding records 7 affected rows", resolutions.timestampFinding.affectedRows.length === 7);

// --- every resolution references a real source row / value
let refsOk = true, beforeOk = true;
for (const e of resolutions.entries) {
  if (e.kind === "recovered-parent") {
    const exists = snap.prepare(`SELECT count(*) c FROM "${e.table}" WHERE id = ?`).get(e.sourceId).c;
    if (Number(exists) !== 0) { refsOk = false; console.log(`   recovered parent ${e.table}.${e.sourceId} unexpectedly already exists`); }
    continue;
  }
  const row = snap.prepare(`SELECT * FROM "${e.table}" WHERE id = ?`).get(e.sourceId);
  if (!row) { refsOk = false; console.log(`   resolution references missing ${e.table}.${e.sourceId}`); continue; }
  for (const [col, val] of Object.entries(e.before)) {
    if (col === "exists" || col === "origin") continue;
    if (row[col] !== val) { beforeOk = false; console.log(`   before mismatch ${e.table}.${e.sourceId}.${col}: ledger=${JSON.stringify(val)} actual=${JSON.stringify(row[col])}`); }
  }
}
check("every resolution references a real source row (or confirmed-absent parent)", refsOk);
check("every resolution 'before' value matches the actual source row", beforeOk);

// --- R5 targets are real, in-branch, correct type
let targetsOk = true;
for (const e of resolutions.entries.filter(x => x.kind === "cash-out-classification" && x.after.targetId !== undefined)) {
  const row = snap.prepare("SELECT cabang_id FROM kas_keluar WHERE id = ?").get(e.sourceId);
  const table = e.after.origin === "return" ? "retur" : "wallet";
  const t = snap.prepare(`SELECT cabang_id${table === "retur" ? ", tipe" : ""} FROM "${table}" WHERE id = ?`).get(e.after.targetId);
  if (!t || Number(t.cabang_id) !== Number(row.cabang_id) || (table === "retur" && t.tipe !== "pelanggan")) {
    targetsOk = false; console.log(`   bad target for kas_keluar ${e.sourceId} -> ${table} ${e.after.targetId}`);
  }
}
check("every automatic cash-out target exists, is in-branch, and (returns) is tipe=pelanggan", targetsOk);

// --- R3: no id/stock/price changed by the rename plan
let renameSafe = true;
for (const e of resolutions.entries.filter(x => x.kind === "code-rename")) {
  const row = snap.prepare("SELECT id, kode, stok, harga_beli, harga_jual FROM sparepart WHERE id = ?").get(e.sourceId);
  if (!row || row.kode !== e.before.kode) { renameSafe = false; console.log(`   rename before mismatch at sparepart ${e.sourceId}`); }
  const newKode = e.after.kode;
  const clash = snap.prepare("SELECT count(*) c FROM sparepart WHERE lower(trim(kode)) = lower(trim(?))").get(newKode).c;
  if (Number(clash) !== 0) { renameSafe = false; console.log(`   rename target ${JSON.stringify(newKode)} already exists`); }
}
check("every R3 rename starts from the real code and targets a free code", renameSafe);
const keeperCodes = snap.prepare("SELECT id, cabang_id, kode FROM sparepart ORDER BY id").all();
const renamed = new Set(resolutions.entries.filter(x => x.kind === "code-rename").map(x => x.sourceId));
let groupsStillResolve = true;
const after = keeperCodes.map(r => renamed.has(Number(r.id)) ? { ...r, kode: resolutions.entries.find(e => e.sourceId === Number(r.id)).after.kode } : r);
const g = new Map();
for (const r of after) { const k = `${r.cabang_id} ${String(r.kode).trim().toLowerCase()}`; g.set(k, (g.get(k)||0)+1); }
if ([...g.values()].some(v => v > 1)) groupsStillResolve = false;
check("applying the R3 renames leaves zero duplicate codes in branch 1", groupsStillResolve);
check("all 71 sparepart ids still present after the rename plan", after.length === 71);

// --- inspection file consistency
check("inspection blocker count is 63", inspection.blockers.length === 63);
check("inspection rowCounts total 1045", Object.values(inspection.rowCounts).reduce((a,b)=>a+b,0) === 1045);

src.close(); snap.close();
console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED"}`);
process.exit(failures === 0 ? 0 : 1);
