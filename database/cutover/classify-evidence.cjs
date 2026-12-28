// Task 1 — cash-out classification evidence (R5) + timestamp evidence.
// Read-only. Prints the exact rows needed to decide origins.
const Database = require("better-sqlite3");
const path = require("node:path");

const RUN = path.resolve("database/cutover/20260914-01");
const db = new Database(path.join(RUN, "source.db"), { readonly: true, fileMustExist: true });
db.pragma("query_only = ON");

console.log("=== wallets (id, nama, cabang, saldo) ===");
for (const w of db.prepare("SELECT id, nama, stok_saldo, cabang_id FROM wallet ORDER BY id").all()) {
  console.log(`  ${w.id} | ${JSON.stringify(w.nama)} | branch=${w.cabang_id} | saldo=${w.stok_saldo}`);
}

console.log("\n=== branches ===");
for (const b of db.prepare("SELECT id, nama FROM cabang ORDER BY id").all()) console.log(`  ${b.id} | ${JSON.stringify(b.nama)}`);

console.log("\n=== retur rows ===");
for (const r of db.prepare("SELECT id, no_retur, tanggal, tipe, referensi_id, referensi_tipe, sparepart_id, jumlah, nominal, keterangan, cabang_id, user_id FROM retur ORDER BY id").all()) {
  console.log("  " + JSON.stringify(r));
}

console.log("\n=== all 50 kas_keluar rows ===");
for (const r of db.prepare("SELECT id, tanggal, keperluan, nominal, keterangan, cabang_id, user_id FROM kas_keluar ORDER BY id").all()) {
  console.log(`  ${r.id} | ${r.tanggal} | branch=${r.cabang_id} | Rp${r.nominal} | keperluan=${JSON.stringify(r.keperluan)} | ket=${JSON.stringify(r.keterangan)}`);
}

console.log("\n=== timestamp hour distributions ===");
const FIELDS = [
  ["cabang", "created_at"], ["user", "created_at"], ["sparepart", "created_at"],
  ["jasa_service", "created_at"], ["penjualan", "tanggal"], ["service", "tanggal"],
  ["kas_masuk", "tanggal"], ["kas_keluar", "tanggal"], ["retur", "tanggal"], ["top_up", "tanggal"],
];
for (const [t, c] of FIELDS) {
  const rows = db.prepare(`SELECT "${c}" AS v FROM "${t}" WHERE "${c}" IS NOT NULL`).all();
  const hours = {};
  for (const r of rows) { const h = String(r.v).slice(11, 13); if (h) hours[h] = (hours[h] || 0) + 1; }
  const keys = Object.keys(hours).sort();
  const spread = keys.length ? `${keys[0]}..${keys[keys.length - 1]}` : "none";
  console.log(`  ${t}.${c}: n=${rows.length} hours=${spread} ${JSON.stringify(hours)}`);
}

console.log("\n=== cash-in pair 214/215 detail ===");
for (const r of db.prepare("SELECT id, tanggal, sumber, referensi_id, nominal, keterangan, cabang_id, user_id FROM kas_masuk WHERE id IN (214,215) ORDER BY id").all()) {
  console.log("  " + JSON.stringify(r));
}
console.log("  service 53: " + JSON.stringify(db.prepare("SELECT id, no_nota, pelanggan, total, cabang_id FROM service WHERE id = 53").get()));

console.log("\n=== technician 2 evidence ===");
for (const r of db.prepare("SELECT id, no_nota, cabang_id, teknisi_id, user_id, status FROM service WHERE teknisi_id = 2 ORDER BY id").all()) {
  console.log("  " + JSON.stringify(r));
}
console.log("  user 2: " + JSON.stringify(db.prepare("SELECT id, username, nama_lengkap, role, cabang_id, aktif FROM user WHERE id = 2").get()));

console.log("\n=== orphan line detail ===");
console.log("  service_sparepart 3: " + JSON.stringify(db.prepare("SELECT * FROM service_sparepart WHERE id = 3").get()));
console.log("  service_jasa 2: " + JSON.stringify(db.prepare("SELECT * FROM service_jasa WHERE id = 2").get()));
console.log("  parent service 2: " + JSON.stringify(db.prepare("SELECT id, no_nota, pelanggan, cabang_id, total, total_sparepart FROM service WHERE id = 2").get()));
console.log("  parent service 3: " + JSON.stringify(db.prepare("SELECT id, no_nota, pelanggan, cabang_id, total, total_jasa FROM service WHERE id = 3").get()));
console.log("  sparepart ids present: " + JSON.stringify(db.prepare("SELECT min(id) mn, max(id) mx, count(*) n FROM sparepart").get()));
console.log("  jasa_service ids present: " + JSON.stringify(db.prepare("SELECT min(id) mn, max(id) mx, count(*) n FROM jasa_service").get()));

db.close();
