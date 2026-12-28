// Task 1 — finalize resolutions.json: enumerate ALL rows written after the host
// timezone changed, with exact before/after evidence, and state the ruling.
const fs = require("node:fs");
const path = require("node:path");

const RUN = path.resolve("database/cutover/20260914-01");
const file = path.join(RUN, "resolutions.json");
const resolutions = JSON.parse(fs.readFileSync(file, "utf8"));

// Rows written by the explicit datetime.now() call sites after the host moved to UTC+8.
// Detected by (a) a paired utcnow-written parent differing by exactly +8h, or
// (b) falling in the July+ window with no paired parent.
const exceptions = [
  { table: "kas_masuk", id: 398, tanggal: "2026-07-04 01:18:43.648133", detection: "paired top_up 266 at 2026-07-03 17:18:43.647423 => +8.0000h", trueInstantUtc: "2026-07-03 17:18:43.648133" },
  { table: "kas_masuk", id: 399, tanggal: "2026-07-04 01:19:25.864389", detection: "paired penjualan 14 at 2026-07-03 17:19:25.863390 => +8.0000h", trueInstantUtc: "2026-07-03 17:19:25.864389" },
  { table: "kas_masuk", id: 400, tanggal: "2026-07-04 01:22:40.683303", detection: "paired service 92 at 2026-07-03 17:22:26.853938 => +8.0038h", trueInstantUtc: "2026-07-03 17:22:40.683303" },
  { table: "kas_keluar", id: 47, tanggal: "2026-07-03 23:18:38.124344", detection: "July+ window; no paired parent; host was UTC+8 by this date", trueInstantUtc: "2026-07-03 15:18:38.124344" },
  { table: "kas_keluar", id: 48, tanggal: "2026-07-03 23:18:46.759785", detection: "July+ window; no paired parent; host was UTC+8 by this date", trueInstantUtc: "2026-07-03 15:18:46.759785" },
  { table: "kas_keluar", id: 49, tanggal: "2026-07-03 23:25:44.553305", detection: "July+ window; no paired parent; host was UTC+8 by this date", trueInstantUtc: "2026-07-03 15:25:44.553305" },
  { table: "kas_keluar", id: 50, tanggal: "2026-09-07 20:01:09.935800", detection: "paired retur 1 at 2026-09-07 12:01:09.939427 => +8.0000h", trueInstantUtc: "2026-09-07 12:01:09.935800" },
];

resolutions.timestampFinding = {
  summary:
    "The legacy source wrote naive timestamps from two different clocks, and the legacy host's timezone changed mid-history. Interpreting every field as UTC is exactly correct for 9 of the 12 fields and for ~99% of cash rows; the 7 enumerated rows below are the sole deviation.",
  modelDefaults: {
    writer: "datetime.utcnow() — a true UTC wall clock",
    fields: [
      "cabang.created_at", "user.created_at", "pelanggan.created_at", "sparepart.created_at",
      "jasa_service.created_at", "penjualan.tanggal", "pembayaran_piutang.tanggal",
      "service.tanggal", "retur.tanggal", "top_up.tanggal",
    ],
    evidence: "app_fastapi/models/{user,inventory,transaction,finance}.py declare default=datetime.utcnow",
  },
  explicitWriters: {
    writer: "datetime.now() — the HOST LOCAL wall clock, not UTC",
    fields: ["kas_masuk.tanggal", "kas_keluar.tanggal"],
    evidence: "app_fastapi/services/kas.py:54 (create_kas_masuk) and :93 (create_kas_keluar)",
  },
  observed: [
    "April-May 2026: every cash row that pairs with a transaction row differs by 0h. The host clock read UTC, so datetime.now() == datetime.utcnow(). 375 of 382 kas_masuk rows and 46 of 50 kas_keluar rows fall in this period.",
    "July 2026 onward: every cash row that pairs with a transaction row differs by exactly 8h. The host moved to UTC+8, so datetime.now() began writing a UTC+8 wall clock while datetime.utcnow() kept writing UTC.",
    "Confirmed on all three cash-in sources (penjualan 14, service 92, top_up 266) and on the single retur-linked cash-out (kas_keluar 50 vs retur 1).",
  ],
  affectedRows: exceptions,
  ruling:
    "Policy uses mode=utc with timezone=UTC for all twelve timestamp fields. This reproduces the true UTC instant exactly for every utcnow-written field and for the April-May cash rows. The alternative (timezone=Asia/Makassar for the cash fields) would be exact for these 7 rows but would introduce an 8-hour error into the other 375 cash-in and 46 cash-out rows, which are currently exact.",
  consequence:
    "The 7 enumerated rows will read 8 hours later than the true instant. They are the only rows affected. Their true instants are recorded above so the owner can correct them by row edit if they prefer; no source row is modified by this plan, and no automated preservation check is loosened.",
  note:
    "APP_TIMEZONE is not set in .env today, so the app's report layer already defaults to Asia/Makassar for day grouping. That default is preserved; the policy does not change it.",
};

fs.writeFileSync(file, JSON.stringify(resolutions, null, 2) + "\n");
console.log(JSON.stringify({ entries: resolutions.entries.length, exceptions: resolutions.timestampFinding.affectedRows.length }, null, 2));
