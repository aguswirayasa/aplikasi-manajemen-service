// Task 1 — (a) search every DB copy for the missing parents, (b) cross-reference
// timestamp pairs to prove per-field source timezone from evidence.
const Database = require("better-sqlite3");
const fs = require("node:fs");
const path = require("node:path");

const RUN = path.resolve("database/cutover/20260914-01");
const db = new Database(path.join(RUN, "source.db"), { readonly: true, fileMustExist: true });
db.pragma("query_only = ON");

console.log("=== (a) search all db copies for missing parents ===");
const candidates = ["database/sparepart.db", "sparepart.db", "app_fastapi/sparepart.db", "dev.db", "master-test-36012.db"];
for (const c of candidates) {
  if (!fs.existsSync(c)) { console.log(`  ${c}: (absent)`); continue; }
  let other;
  try { other = new Database(c, { readonly: true, fileMustExist: true }); } catch (e) { console.log(`  ${c}: (unreadable: ${e.message})`); continue; }
  const out = { file: c };
  try {
    const tables = other.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    if (tables.includes("sparepart")) {
      const s4 = other.prepare("SELECT id, kode, nama, harga_beli, harga_jual, stok, cabang_id FROM sparepart WHERE id = 4").get();
      const n = other.prepare("SELECT count(*) c FROM sparepart").get().c;
      out.sparepart4 = s4 ?? null; out.sparepartCount = Number(n);
    }
    if (tables.includes("jasa_service")) {
      const j9 = other.prepare("SELECT id, nama, harga FROM jasa_service WHERE id = 9").get();
      const n = other.prepare("SELECT count(*) c FROM jasa_service").get().c;
      out.jasaService9 = j9 ?? null; out.jasaCount = Number(n);
    }
    // also look for any sparepart named like the orphan, or any row with harga 100000
    if (tables.includes("sparepart")) {
      out.sparepartHargaJual100000 = other.prepare("SELECT id, kode, nama, harga_jual, stok FROM sparepart WHERE harga_jual = 100000").all();
      out.sparepartMaxId = other.prepare("SELECT max(id) m FROM sparepart").get().m;
    }
    if (tables.includes("jasa_service")) {
      out.jasaHarga45000 = other.prepare("SELECT id, nama, harga FROM jasa_service WHERE harga = 45000").all();
      out.jasaMaxId = other.prepare("SELECT max(id) m FROM jasa_service").get().m;
    }
  } catch (e) { out.error = e.message; }
  other.close();
  console.log("  " + JSON.stringify(out));
}

console.log("\n=== (b) timestamp cross-references (UTC vs local = 8h) ===");
function delta(a, b) {
  const ta = Date.parse(String(a).replace(" ", "T") + "Z");
  const tb = Date.parse(String(b).replace(" ", "T") + "Z");
  return ((tb - ta) / 3600000).toFixed(4);
}

// kas_keluar 50 vs retur 1 — same event
const k50 = db.prepare("SELECT tanggal FROM kas_keluar WHERE id = 50").get();
const r1 = db.prepare("SELECT tanggal FROM retur WHERE id = 1").get();
console.log(`  kas_keluar50=${k50.tanggal}  retur1=${r1.tanggal}  delta_hours=${delta(r1.tanggal, k50.tanggal)}`);

// service rows and their linked kas_masuk (sumber='service')
console.log("\n  service -> kas_masuk pairs (first 8):");
const pairs = db.prepare(`
  SELECT k.id AS kas_id, k.tanggal AS kas_tgl, s.id AS svc_id, s.tanggal AS svc_tgl
  FROM kas_masuk k JOIN service s ON s.id = k.referensi_id
  WHERE k.sumber = 'service' ORDER BY k.id LIMIT 8`).all();
for (const p of pairs) console.log(`    kas=${p.kas_id} ${p.kas_tgl} | svc=${p.svc_id} ${p.svc_tgl} | delta=${delta(p.svc_tgl, p.kas_tgl)}`);

console.log("\n  penjualan -> kas_masuk pairs (first 8):");
const sp = db.prepare(`
  SELECT k.id AS kas_id, k.tanggal AS kas_tgl, p.id AS pj_id, p.tanggal AS pj_tgl
  FROM kas_masuk k JOIN penjualan p ON p.id = k.referensi_id
  WHERE k.sumber = 'penjualan' ORDER BY k.id LIMIT 8`).all();
for (const p of sp) console.log(`    kas=${p.kas_id} ${p.kas_tgl} | pj=${p.pj_id} ${p.pj_tgl} | delta=${delta(p.pj_tgl, p.kas_tgl)}`);

console.log("\n  top_up -> kas_masuk pairs (first 8):");
const tp = db.prepare(`
  SELECT k.id AS kas_id, k.tanggal AS kas_tgl, t.id AS tu_id, t.tanggal AS tu_tgl
  FROM kas_masuk k JOIN top_up t ON t.id = k.referensi_id
  WHERE k.sumber = 'topup' ORDER BY k.id LIMIT 8`).all();
for (const p of tp) console.log(`    kas=${p.kas_id} ${p.kas_tgl} | tu=${p.tu_id} ${p.tu_tgl} | delta=${delta(p.tu_tgl, p.kas_tgl)}`);

// manual cash rows: distribution of hour tells local vs utc
console.log("\n  kas_masuk by sumber: hour distribution");
for (const s of db.prepare("SELECT DISTINCT sumber FROM kas_masuk ORDER BY sumber").all().map((r) => r.sumber)) {
  const rows = db.prepare("SELECT tanggal FROM kas_masuk WHERE sumber = ? AND tanggal IS NOT NULL").all(s);
  const hours = {};
  for (const r of rows) { const h = String(r.tanggal).slice(11, 13); hours[h] = (hours[h] || 0) + 1; }
  const keys = Object.keys(hours).sort();
  console.log(`    ${s}: n=${rows.length} hours=${keys[0]}..${keys[keys.length - 1]} ${JSON.stringify(hours)}`);
}

// penjualan: are any created by a route that writes now()?
console.log("\n  penjualan.tanggal vs service.tanggal hour spread (both should be UTC if model-default only)");
for (const [t, c] of [["penjualan", "tanggal"], ["service", "tanggal"], ["top_up", "tanggal"], ["sparepart", "created_at"]]) {
  const rows = db.prepare(`SELECT "${c}" AS v FROM "${t}" WHERE "${c}" IS NOT NULL`).all();
  const hours = {};
  for (const r of rows) { const h = String(r.v).slice(11, 13); hours[h] = (hours[h] || 0) + 1; }
  const keys = Object.keys(hours).sort();
  console.log(`    ${t}.${c}: n=${rows.length} hours=${keys[0]}..${keys[keys.length - 1]}`);
}

db.close();
