// Task 1 — verify the enumerated host-timezone-change rows and confirm no other
// cash row after the change lacks a paired UTC-written row.
const Database = require("better-sqlite3");
const path = require("node:path");

const RUN = path.resolve("database/cutover/20260914-01");
const db = new Database(path.join(RUN, "source.db"), { readonly: true, fileMustExist: true });
db.pragma("query_only = ON");

console.log("=== the 4 enumerated exception rows ===");
for (const id of [398, 399, 400]) {
  const r = db.prepare("SELECT id, tanggal, sumber, referensi_id, nominal, keterangan FROM kas_masuk WHERE id = ?").get(id);
  const parentTable = r.sumber === "penjualan" ? "penjualan" : r.sumber === "service" ? "service" : "top_up";
  const p = db.prepare(`SELECT id, tanggal FROM "${parentTable}" WHERE id = ?`).get(r.referensi_id);
  console.log(`  kas_masuk ${id}: ${r.tanggal} sumber=${r.sumber} ref=${r.referensi_id} nominal=${r.nominal} ket=${JSON.stringify(r.keterangan)}`);
  console.log(`     paired ${parentTable} ${p?.id}: ${p?.tanggal}`);
}
const k50 = db.prepare("SELECT id, tanggal, keperluan, nominal, keterangan FROM kas_keluar WHERE id = 50").get();
console.log(`  kas_keluar ${k50.id}: ${k50.tanggal} ${JSON.stringify(k50.keperluan)} nominal=${k50.nominal} ket=${JSON.stringify(k50.keterangan)}`);
console.log(`     paired retur 1: ${db.prepare("SELECT tanggal FROM retur WHERE id = 1").get().tanggal}`);

console.log("\n=== every kas row dated 2026-07-01 or later, with its pair ===");
for (const r of db.prepare("SELECT id, tanggal, sumber, referensi_id, nominal FROM kas_masuk WHERE tanggal >= '2026-07-01' ORDER BY id").all()) {
  const parentTable = r.sumber === "penjualan" ? "penjualan" : r.sumber === "service" ? "service" : r.sumber === "topup" ? "top_up" : null;
  let paired = "n/a";
  if (parentTable) { const p = db.prepare(`SELECT tanggal FROM "${parentTable}" WHERE id = ?`).get(r.referensi_id); paired = p ? p.tanggal : "MISSING"; }
  console.log(`  kas_masuk ${r.id}: ${r.tanggal} sumber=${r.sumber} ref=${r.referensi_id} -> paired=${paired}`);
}
for (const r of db.prepare("SELECT id, tanggal, keperluan FROM kas_keluar WHERE tanggal >= '2026-07-01' ORDER BY id").all()) {
  console.log(`  kas_keluar ${r.id}: ${r.tanggal} ${JSON.stringify(r.keperluan)}`);
}

console.log("\n=== transaction rows dated 2026-07-01 or later ===");
for (const [t, c] of [["penjualan", "tanggal"], ["service", "tanggal"], ["top_up", "tanggal"], ["retur", "tanggal"]]) {
  for (const r of db.prepare(`SELECT id, "${c}" AS v FROM "${t}" WHERE "${c}" >= '2026-07-01' ORDER BY id`).all()) {
    console.log(`  ${t} ${r.id}: ${r.v}`);
  }
}

console.log("\n=== sanity: do the 3 July kas_masuk rows sit +8h from their parents? ===");
for (const id of [398, 399, 400]) {
  const r = db.prepare("SELECT sumber, referensi_id, tanggal FROM kas_masuk WHERE id = ?").get(id);
  const parentTable = r.sumber === "penjualan" ? "penjualan" : r.sumber === "service" ? "service" : "top_up";
  const p = db.prepare(`SELECT tanggal FROM "${parentTable}" WHERE id = ?`).get(r.referensi_id);
  const delta = (Date.parse(String(r.tanggal).replace(" ", "T") + "Z") - Date.parse(String(p.tanggal).replace(" ", "T") + "Z")) / 3600000;
  console.log(`  kas_masuk ${id} vs ${parentTable} ${r.referensi_id}: delta=${delta.toFixed(4)}h`);
}

db.close();
