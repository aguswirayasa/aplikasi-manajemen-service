// Task 1 — establish the source timezone per field from evidence.
// Method: legacy model defaults use datetime.utcnow (UTC wall clock); the cash
// service explicitly uses datetime.now() (host local wall clock). For rows that
// are provably the same business event, the delta reveals the host UTC offset at
// that moment. If the offset is not constant, the source is MIXED and must be
// reported as such.
const Database = require("better-sqlite3");
const path = require("node:path");

const RUN = path.resolve("database/cutover/20260914-01");
const db = new Database(path.join(RUN, "source.db"), { readonly: true, fileMustExist: true });
db.pragma("query_only = ON");

function parseNaive(s) {
  // Interpret the naive string as if it were UTC, purely to measure differences.
  return Date.parse(String(s).replace(" ", "T") + "Z");
}
function deltaHours(a, b) {
  return (parseNaive(b) - parseNaive(a)) / 3600000;
}

console.log("=== same-event pairs: transaction (utcnow default) vs kas (explicit now()) ===");
console.log("A delta near 0 means host local == UTC at that moment; near +8 means local == UTC+8.\n");

const groups = [
  ["penjualan", "penjualan"],
  ["service", "service"],
  ["top_up", "topup"],
];
const allDeltas = [];
for (const [table, sumber] of groups) {
  const rows = db.prepare(`
    SELECT k.id AS kas_id, k.tanggal AS kas_tgl, t.id AS tx_id, t.tanggal AS tx_tgl
    FROM kas_masuk k JOIN "${table}" t ON t.id = k.referensi_id
    WHERE k.sumber = ? ORDER BY k.id`).all(sumber);
  const deltas = rows.map((r) => ({ kasId: r.kas_id, txId: r.tx_id, txDate: String(r.tx_tgl).slice(0, 10), delta: Number(deltaHours(r.tx_tgl, r.kas_tgl).toFixed(4)) }));
  const byMonth = {};
  for (const d of deltas) {
    const m = d.txDate.slice(0, 7);
    (byMonth[m] = byMonth[m] || []).push(d.delta);
  }
  console.log(`  ${table} -> kas_masuk (n=${deltas.length})`);
  for (const [m, list] of Object.entries(byMonth).sort()) {
    const min = Math.min(...list), max = Math.max(...list);
    console.log(`    ${m}: n=${list.length} delta min=${min} max=${max}`);
  }
  allDeltas.push(...deltas);
}

console.log("\n=== retur (utcnow default) vs kas_keluar (explicit now()) ===");
const returRows = db.prepare("SELECT id, no_retur, tanggal, nominal FROM retur ORDER BY id").all();
const kk = db.prepare("SELECT id, tanggal, nominal, keperluan, keterangan FROM kas_keluar WHERE keperluan LIKE 'Retur%' ORDER BY id").all();
for (const r of returRows) {
  for (const k of kk) {
    console.log(`  retur ${r.id} ${r.tanggal} <-> kas_keluar ${k.id} ${k.tanggal} delta=${deltaHours(r.tanggal, k.tanggal).toFixed(4)}h  (${k.keterangan})`);
  }
}

console.log("\n=== every kas_masuk row's own hour, grouped by month, per sumber ===");
const byMonthSumber = db.prepare(`
  SELECT substr(tanggal,1,7) AS ym, sumber, tanggal FROM kas_masuk WHERE tanggal IS NOT NULL ORDER BY id`).all();
const buckets = {};
for (const r of byMonthSumber) {
  const key = `${r.ym}|${r.sumber}`;
  const h = String(r.tanggal).slice(11, 13);
  (buckets[key] = buckets[key] || []).push(Number(h));
}
for (const key of Object.keys(buckets).sort()) {
  const hs = buckets[key];
  console.log(`  ${key}: n=${hs.length} min=${Math.min(...hs)} max=${Math.max(...hs)}`);
}

console.log("\n=== kas_keluar rows outside 08..21 local, and their month ===");
for (const r of db.prepare("SELECT id, tanggal, keperluan FROM kas_keluar ORDER BY id").all()) {
  const h = Number(String(r.tanggal).slice(11, 13));
  if (h < 8 || h > 21) console.log(`  id=${r.id} ${r.tanggal} hour=${h} ${JSON.stringify(r.keperluan)}`);
}

console.log("\n=== date ranges per table ===");
for (const [t, c] of [["penjualan", "tanggal"], ["service", "tanggal"], ["top_up", "tanggal"], ["kas_masuk", "tanggal"], ["kas_keluar", "tanggal"], ["retur", "tanggal"], ["sparepart", "created_at"], ["jasa_service", "created_at"], ["user", "created_at"], ["cabang", "created_at"]]) {
  const r = db.prepare(`SELECT min("${c}") mn, max("${c}") mx, count(*) n FROM "${t}"`).get();
  console.log(`  ${t}.${c}: n=${r.n} min=${r.mn} max=${r.mx}`);
}

db.close();
