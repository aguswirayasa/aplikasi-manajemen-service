-- T01 target migration.
--
-- The baseline mirrors the legacy FLOAT schema. This migration rebuilds each
-- table so SQLite INTEGER values hold exact hundredths of a rupiah, preserves
-- every legacy id/text snapshot, and adds only the integrity fields described
-- by the target architecture. The controlled converter performs stricter
-- decimal/timezone/anomaly checks before applying this migration to a copied
-- source; unresolved legacy cash links intentionally remain unresolved.
--
-- SQLite REAL arithmetic is not an exact decimal converter. The ROUND calls
-- below are a provisional SQL-side rebuild only; a populated copy MUST be
-- accepted through lib/server/legacy.verifyConvertedMoney, which reparses
-- every money value with the exact JavaScript decimal parser and aborts on
-- any drift or signed 64-bit overflow. Fresh empty databases have no rows to
-- convert and therefore do not need that populated-copy gate.

PRAGMA foreign_keys = OFF;

CREATE TABLE "_new_cabang" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nama" VARCHAR(100) NOT NULL,
    "alamat" VARCHAR(200),
    "telepon" VARCHAR(20),
    "aktif" BOOLEAN NOT NULL DEFAULT 1,
    "created_at" DATETIME,
    "nama_normalized" TEXT NOT NULL DEFAULT ''
);

CREATE TABLE "_new_user" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" VARCHAR(80) NOT NULL,
    "password" VARCHAR(200) NOT NULL,
    "nama_lengkap" VARCHAR(100) NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "cabang_id" INTEGER,
    "aktif" BOOLEAN NOT NULL DEFAULT 1,
    "created_at" DATETIME,
    "auth_version" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "_new_user_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_user_role_check" CHECK ("role" IN ('admin', 'kasir', 'teknisi'))
);

CREATE TABLE "_new_pelanggan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nama" VARCHAR(100) NOT NULL,
    "no_hp" VARCHAR(20),
    "alamat" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "created_at" DATETIME,
    CONSTRAINT "_new_pelanggan_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

CREATE TABLE "_new_sparepart" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kode" VARCHAR(50) NOT NULL,
    "nama" VARCHAR(100) NOT NULL,
    "harga_beli" BIGINT NOT NULL,
    "harga_jual" BIGINT NOT NULL,
    "stok" INTEGER NOT NULL,
    "cabang_id" INTEGER NOT NULL,
    "created_at" DATETIME,
    "kode_normalized" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "_new_sparepart_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_sparepart_stok_check" CHECK ("stok" >= 0),
    CONSTRAINT "_new_sparepart_harga_beli_check" CHECK ("harga_beli" >= 0),
    CONSTRAINT "_new_sparepart_harga_jual_check" CHECK ("harga_jual" >= 0)
);

CREATE TABLE "_new_jasa_service" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nama" VARCHAR(100) NOT NULL,
    "harga" BIGINT NOT NULL,
    "created_at" DATETIME,
    CONSTRAINT "_new_jasa_service_harga_check" CHECK ("harga" >= 0)
);

CREATE TABLE "_new_wallet" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nama" VARCHAR(50) NOT NULL,
    "stok_saldo" BIGINT,
    "biaya_admin_default" BIGINT,
    "cabang_id" INTEGER NOT NULL,
    "nama_normalized" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "_new_wallet_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_wallet_stok_saldo_check" CHECK ("stok_saldo" IS NULL OR "stok_saldo" >= 0),
    CONSTRAINT "_new_wallet_biaya_admin_check" CHECK ("biaya_admin_default" IS NULL OR "biaya_admin_default" >= 0)
);

CREATE TABLE "_new_penjualan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_nota" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" VARCHAR(100),
    "total" BIGINT NOT NULL DEFAULT 0,
    "diskon" BIGINT NOT NULL DEFAULT 0,
    "laba" BIGINT NOT NULL DEFAULT 0,
    "status_pembayaran" VARCHAR(20) NOT NULL DEFAULT 'lunas',
    "dibayar" BIGINT NOT NULL DEFAULT 0,
    "sisa" BIGINT NOT NULL DEFAULT 0,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'selesai',
    "initial_payment" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "_new_penjualan_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_penjualan_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_penjualan_status_pembayaran_check" CHECK ("status_pembayaran" IN ('lunas', 'kasbon')),
    CONSTRAINT "_new_penjualan_status_check" CHECK ("status" IN ('selesai', 'dibatalkan')),
    CONSTRAINT "_new_penjualan_money_check" CHECK ("total" >= 0 AND "diskon" >= 0 AND "dibayar" >= 0 AND "sisa" >= 0 AND "initial_payment" >= 0)
);

CREATE TABLE "_new_penjualan_item" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "penjualan_id" INTEGER NOT NULL,
    "sparepart_id" INTEGER NOT NULL,
    "jumlah" INTEGER NOT NULL,
    "harga_beli" BIGINT NOT NULL,
    "harga_jual" BIGINT NOT NULL,
    "subtotal" BIGINT NOT NULL,
    "laba" BIGINT NOT NULL,
    CONSTRAINT "_new_penjualan_item_penjualan_id_fkey" FOREIGN KEY ("penjualan_id") REFERENCES "_new_penjualan" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "_new_penjualan_item_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "_new_sparepart" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_penjualan_item_quantity_check" CHECK ("jumlah" > 0),
    CONSTRAINT "_new_penjualan_item_money_check" CHECK ("harga_beli" >= 0 AND "harga_jual" >= 0 AND "subtotal" >= 0)
);

CREATE TABLE "_new_pembayaran_piutang" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "penjualan_id" INTEGER NOT NULL,
    "tanggal" DATETIME,
    "nominal" BIGINT NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "_new_pembayaran_piutang_penjualan_id_fkey" FOREIGN KEY ("penjualan_id") REFERENCES "_new_penjualan" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "_new_pembayaran_piutang_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_pembayaran_piutang_nominal_check" CHECK ("nominal" >= 0)
);

CREATE TABLE "_new_service" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_nota" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" VARCHAR(100) NOT NULL,
    "no_hp" VARCHAR(20),
    "merk_hp" VARCHAR(50),
    "kerusakan" TEXT,
    "teknisi_id" INTEGER,
    "total_jasa" BIGINT NOT NULL DEFAULT 0,
    "total_sparepart" BIGINT NOT NULL DEFAULT 0,
    "laba_jasa" BIGINT NOT NULL DEFAULT 0,
    "laba_sparepart" BIGINT NOT NULL DEFAULT 0,
    "total" BIGINT NOT NULL DEFAULT 0,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'proses',
    CONSTRAINT "_new_service_teknisi_id_fkey" FOREIGN KEY ("teknisi_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_service_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_service_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_service_status_check" CHECK ("status" IN ('proses', 'selesai', 'dibatalkan')),
    CONSTRAINT "_new_service_money_check" CHECK ("total_jasa" >= 0 AND "total_sparepart" >= 0 AND "total" >= 0)
);

CREATE TABLE "_new_service_sparepart" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "service_id" INTEGER NOT NULL,
    "sparepart_id" INTEGER NOT NULL,
    "jumlah" INTEGER NOT NULL,
    "harga_beli" BIGINT NOT NULL,
    "harga_jual" BIGINT NOT NULL,
    "subtotal" BIGINT NOT NULL,
    "laba" BIGINT NOT NULL,
    CONSTRAINT "_new_service_sparepart_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "_new_service" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "_new_service_sparepart_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "_new_sparepart" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_service_sparepart_quantity_check" CHECK ("jumlah" > 0),
    CONSTRAINT "_new_service_sparepart_money_check" CHECK ("harga_beli" >= 0 AND "harga_jual" >= 0 AND "subtotal" >= 0)
);

CREATE TABLE "_new_service_jasa" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "service_id" INTEGER NOT NULL,
    "jasa_id" INTEGER NOT NULL,
    "harga" BIGINT NOT NULL,
    CONSTRAINT "_new_service_jasa_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "_new_service" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "_new_service_jasa_jasa_id_fkey" FOREIGN KEY ("jasa_id") REFERENCES "_new_jasa_service" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_service_jasa_harga_check" CHECK ("harga" >= 0)
);

CREATE TABLE "_new_kas_masuk" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tanggal" DATETIME,
    "sumber" VARCHAR(50) NOT NULL,
    "referensi_id" INTEGER,
    "nominal" BIGINT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "origin" VARCHAR(30) NOT NULL DEFAULT 'legacy_unresolved',
    "sale_id" INTEGER,
    "service_id" INTEGER,
    "top_up_id" INTEGER,
    "payment_id" INTEGER,
    CONSTRAINT "_new_kas_masuk_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_masuk_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_masuk_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "_new_penjualan" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_masuk_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "_new_service" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_masuk_top_up_id_fkey" FOREIGN KEY ("top_up_id") REFERENCES "_new_top_up" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_masuk_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "_new_pembayaran_piutang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_masuk_nominal_check" CHECK ("nominal" >= 0),
    CONSTRAINT "_new_kas_masuk_origin_check" CHECK (
      "origin" IN ('manual', 'sale', 'service', 'topup', 'payment', 'legacy_unresolved')
      AND (
        ("origin" = 'legacy_unresolved' AND "sale_id" IS NULL AND "service_id" IS NULL AND "top_up_id" IS NULL AND "payment_id" IS NULL)
        OR ("origin" = 'manual' AND "sale_id" IS NULL AND "service_id" IS NULL AND "top_up_id" IS NULL AND "payment_id" IS NULL)
        OR ("origin" = 'sale' AND "sale_id" IS NOT NULL AND "service_id" IS NULL AND "top_up_id" IS NULL AND "payment_id" IS NULL)
        OR ("origin" = 'service' AND "sale_id" IS NULL AND "service_id" IS NOT NULL AND "top_up_id" IS NULL AND "payment_id" IS NULL)
        OR ("origin" = 'topup' AND "sale_id" IS NULL AND "service_id" IS NULL AND "top_up_id" IS NOT NULL AND "payment_id" IS NULL)
        OR ("origin" = 'payment' AND "sale_id" IS NULL AND "service_id" IS NULL AND "top_up_id" IS NULL AND "payment_id" IS NOT NULL)
      )
    )
);

CREATE TABLE "_new_kas_keluar" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tanggal" DATETIME,
    "keperluan" VARCHAR(100) NOT NULL,
    "nominal" BIGINT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "origin" VARCHAR(30) NOT NULL DEFAULT 'manual',
    "return_id" INTEGER,
    "wallet_id" INTEGER,
    CONSTRAINT "_new_kas_keluar_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_keluar_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_keluar_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "_new_retur" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_keluar_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "_new_wallet" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_kas_keluar_nominal_check" CHECK ("nominal" >= 0),
    CONSTRAINT "_new_kas_keluar_origin_check" CHECK (
      "origin" IN ('manual', 'return', 'wallet_refill', 'wallet_adjustment', 'legacy_unresolved')
      AND (
        ("origin" = 'manual' AND "return_id" IS NULL AND "wallet_id" IS NULL)
        OR ("origin" = 'return' AND "return_id" IS NOT NULL AND "wallet_id" IS NULL)
        OR ("origin" IN ('wallet_refill', 'wallet_adjustment') AND "return_id" IS NULL AND "wallet_id" IS NOT NULL)
        OR ("origin" = 'legacy_unresolved' AND "return_id" IS NULL AND "wallet_id" IS NULL)
      )
    )
);

CREATE TABLE "_new_retur" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_retur" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "tipe" VARCHAR(20) NOT NULL,
    "referensi_id" INTEGER,
    "referensi_tipe" VARCHAR(20),
    "sparepart_id" INTEGER,
    "jumlah" INTEGER NOT NULL,
    "nominal" BIGINT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "_new_retur_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "_new_sparepart" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_retur_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_retur_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_retur_tipe_check" CHECK ("tipe" IN ('pelanggan', 'supplier')),
    CONSTRAINT "_new_retur_quantity_check" CHECK ("jumlah" > 0),
    CONSTRAINT "_new_retur_nominal_check" CHECK ("nominal" >= 0)
);

CREATE TABLE "_new_top_up" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_nota" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" VARCHAR(100),
    "wallet_id" INTEGER NOT NULL,
    "nominal" BIGINT NOT NULL,
    "biaya_admin" BIGINT NOT NULL DEFAULT 0,
    "total_bayar" BIGINT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "cabang_id" INTEGER NOT NULL,
    CONSTRAINT "_new_top_up_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "_new_wallet" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_top_up_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_top_up_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_top_up_money_check" CHECK ("nominal" >= 0 AND "biaya_admin" >= 0 AND "total_bayar" >= 0)
);

-- New source tables are empty during the initial target create. The
-- references below still point at the converted tables for normal rehearsals.
CREATE TABLE "_new_nota_sequence" (
    "branch_id" INTEGER NOT NULL,
    "prefix" TEXT NOT NULL,
    "business_date" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    CONSTRAINT "_new_nota_sequence_pkey" PRIMARY KEY ("branch_id", "prefix", "business_date"),
    CONSTRAINT "_new_nota_sequence_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "_new_cabang" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "_new_nota_sequence_value_check" CHECK ("value" >= 0)
);

CREATE TABLE "_new_mutation_request" (
    "actor_id" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "result_id" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "_new_mutation_request_pkey" PRIMARY KEY ("actor_id", "key"),
    CONSTRAINT "_new_mutation_request_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "_new_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

INSERT INTO "_new_cabang" ("id", "nama", "alamat", "telepon", "aktif", "created_at", "nama_normalized")
SELECT "id", "nama", "alamat", "telepon", COALESCE("aktif", 1), "created_at", lower(trim("nama"))
FROM "cabang";

INSERT INTO "_new_user" ("id", "username", "password", "nama_lengkap", "role", "cabang_id", "aktif", "created_at", "auth_version")
SELECT "id", "username", "password", "nama_lengkap", "role", "cabang_id", COALESCE("aktif", 1), "created_at", 0
FROM "user";

INSERT INTO "_new_pelanggan" ("id", "nama", "no_hp", "alamat", "cabang_id", "created_at")
SELECT "id", "nama", "no_hp", "alamat", "cabang_id", "created_at"
FROM "pelanggan";

INSERT INTO "_new_sparepart" ("id", "kode", "nama", "harga_beli", "harga_jual", "stok", "cabang_id", "created_at", "kode_normalized")
SELECT "id", "kode", "nama",
       CAST(ROUND("harga_beli" * 100.0, 0) AS INTEGER),
       CAST(ROUND("harga_jual" * 100.0, 0) AS INTEGER),
       "stok", "cabang_id", "created_at", lower(trim("kode"))
FROM "sparepart";

INSERT INTO "_new_jasa_service" ("id", "nama", "harga", "created_at")
SELECT "id", "nama", CAST(ROUND("harga" * 100.0, 0) AS INTEGER), "created_at"
FROM "jasa_service";

INSERT INTO "_new_wallet" ("id", "nama", "stok_saldo", "biaya_admin_default", "cabang_id", "nama_normalized")
SELECT "id", "nama",
       CASE WHEN "stok_saldo" IS NULL THEN NULL ELSE CAST(ROUND("stok_saldo" * 100.0, 0) AS INTEGER) END,
       CASE WHEN "biaya_admin_default" IS NULL THEN NULL ELSE CAST(ROUND("biaya_admin_default" * 100.0, 0) AS INTEGER) END,
       "cabang_id", lower(trim("nama"))
FROM "wallet";

INSERT INTO "_new_penjualan" ("id", "no_nota", "tanggal", "pelanggan", "total", "diskon", "laba", "status_pembayaran", "dibayar", "sisa", "cabang_id", "user_id", "status", "initial_payment")
SELECT p."id", p."no_nota", p."tanggal", p."pelanggan",
       COALESCE(CAST(ROUND(p."total" * 100.0, 0) AS INTEGER), 0),
       COALESCE(CAST(ROUND(p."diskon" * 100.0, 0) AS INTEGER), 0),
       COALESCE(CAST(ROUND(p."laba" * 100.0, 0) AS INTEGER), 0),
       COALESCE(p."status_pembayaran", 'lunas'),
       COALESCE(CAST(ROUND(p."dibayar" * 100.0, 0) AS INTEGER), 0),
       COALESCE(CAST(ROUND(p."sisa" * 100.0, 0) AS INTEGER), 0),
       p."cabang_id", p."user_id", COALESCE(p."status", 'selesai'),
       COALESCE(CAST(ROUND(p."dibayar" * 100.0, 0) AS INTEGER), 0)
         - COALESCE((SELECT SUM(CAST(ROUND(pp."nominal" * 100.0, 0) AS INTEGER))
                    FROM "pembayaran_piutang" pp WHERE pp."penjualan_id" = p."id"), 0)
FROM "penjualan" p;

INSERT INTO "_new_penjualan_item" ("id", "penjualan_id", "sparepart_id", "jumlah", "harga_beli", "harga_jual", "subtotal", "laba")
SELECT "id", "penjualan_id", "sparepart_id", "jumlah",
       CAST(ROUND("harga_beli" * 100.0, 0) AS INTEGER),
       CAST(ROUND("harga_jual" * 100.0, 0) AS INTEGER),
       CAST(ROUND("subtotal" * 100.0, 0) AS INTEGER),
       CAST(ROUND("laba" * 100.0, 0) AS INTEGER)
FROM "penjualan_item";

INSERT INTO "_new_pembayaran_piutang" ("id", "penjualan_id", "tanggal", "nominal", "user_id")
SELECT "id", "penjualan_id", "tanggal", CAST(ROUND("nominal" * 100.0, 0) AS INTEGER), "user_id"
FROM "pembayaran_piutang";

INSERT INTO "_new_service" ("id", "no_nota", "tanggal", "pelanggan", "no_hp", "merk_hp", "kerusakan", "teknisi_id", "total_jasa", "total_sparepart", "laba_jasa", "laba_sparepart", "total", "cabang_id", "user_id", "status")
SELECT "id", "no_nota", "tanggal", "pelanggan", "no_hp", "merk_hp", "kerusakan", "teknisi_id",
       COALESCE(CAST(ROUND("total_jasa" * 100.0, 0) AS INTEGER), 0),
       COALESCE(CAST(ROUND("total_sparepart" * 100.0, 0) AS INTEGER), 0),
       COALESCE(CAST(ROUND("laba_jasa" * 100.0, 0) AS INTEGER), 0),
       COALESCE(CAST(ROUND("laba_sparepart" * 100.0, 0) AS INTEGER), 0),
       COALESCE(CAST(ROUND("total" * 100.0, 0) AS INTEGER), 0),
       "cabang_id", "user_id", COALESCE("status", 'proses')
FROM "service";

INSERT INTO "_new_service_sparepart" ("id", "service_id", "sparepart_id", "jumlah", "harga_beli", "harga_jual", "subtotal", "laba")
SELECT "id", "service_id", "sparepart_id", "jumlah",
       CAST(ROUND("harga_beli" * 100.0, 0) AS INTEGER),
       CAST(ROUND("harga_jual" * 100.0, 0) AS INTEGER),
       CAST(ROUND("subtotal" * 100.0, 0) AS INTEGER),
       CAST(ROUND("laba" * 100.0, 0) AS INTEGER)
FROM "service_sparepart";

INSERT INTO "_new_service_jasa" ("id", "service_id", "jasa_id", "harga")
SELECT "id", "service_id", "jasa_id", CAST(ROUND("harga" * 100.0, 0) AS INTEGER)
FROM "service_jasa";

INSERT INTO "_new_retur" ("id", "no_retur", "tanggal", "tipe", "referensi_id", "referensi_tipe", "sparepart_id", "jumlah", "nominal", "keterangan", "cabang_id", "user_id")
SELECT "id", "no_retur", "tanggal", "tipe", "referensi_id", "referensi_tipe", "sparepart_id", "jumlah",
       CAST(ROUND("nominal" * 100.0, 0) AS INTEGER), "keterangan", "cabang_id", "user_id"
FROM "retur";

INSERT INTO "_new_top_up" ("id", "no_nota", "tanggal", "pelanggan", "wallet_id", "nominal", "biaya_admin", "total_bayar", "user_id", "cabang_id")
SELECT "id", "no_nota", "tanggal", "pelanggan", "wallet_id",
       CAST(ROUND("nominal" * 100.0, 0) AS INTEGER),
       COALESCE(CAST(ROUND("biaya_admin" * 100.0, 0) AS INTEGER), 0),
       CAST(ROUND("total_bayar" * 100.0, 0) AS INTEGER),
       "user_id", "cabang_id"
FROM "top_up";

INSERT INTO "_new_kas_masuk" ("id", "tanggal", "sumber", "referensi_id", "nominal", "keterangan", "cabang_id", "user_id", "origin")
SELECT "id", "tanggal", "sumber", "referensi_id", CAST(ROUND("nominal" * 100.0, 0) AS INTEGER),
       "keterangan", "cabang_id", "user_id",
       CASE WHEN lower(trim("sumber")) = 'manual' THEN 'manual' ELSE 'legacy_unresolved' END
FROM "kas_masuk";

INSERT INTO "_new_kas_keluar" ("id", "tanggal", "keperluan", "nominal", "keterangan", "cabang_id", "user_id", "origin")
SELECT "id", "tanggal", "keperluan", CAST(ROUND("nominal" * 100.0, 0) AS INTEGER),
       "keterangan", "cabang_id", "user_id", 'manual'
FROM "kas_keluar";

DROP TABLE "kas_masuk";
DROP TABLE "kas_keluar";
DROP TABLE "retur";
DROP TABLE "service_jasa";
DROP TABLE "service_sparepart";
DROP TABLE "service";
DROP TABLE "pembayaran_piutang";
DROP TABLE "penjualan_item";
DROP TABLE "penjualan";
DROP TABLE "top_up";
DROP TABLE "wallet";
DROP TABLE "sparepart";
DROP TABLE "jasa_service";
DROP TABLE "pelanggan";
DROP TABLE "user";
DROP TABLE "cabang";

ALTER TABLE "_new_cabang" RENAME TO "cabang";
ALTER TABLE "_new_user" RENAME TO "user";
ALTER TABLE "_new_pelanggan" RENAME TO "pelanggan";
ALTER TABLE "_new_sparepart" RENAME TO "sparepart";
ALTER TABLE "_new_jasa_service" RENAME TO "jasa_service";
ALTER TABLE "_new_wallet" RENAME TO "wallet";
ALTER TABLE "_new_penjualan" RENAME TO "penjualan";
ALTER TABLE "_new_penjualan_item" RENAME TO "penjualan_item";
ALTER TABLE "_new_pembayaran_piutang" RENAME TO "pembayaran_piutang";
ALTER TABLE "_new_service" RENAME TO "service";
ALTER TABLE "_new_service_sparepart" RENAME TO "service_sparepart";
ALTER TABLE "_new_service_jasa" RENAME TO "service_jasa";
ALTER TABLE "_new_kas_masuk" RENAME TO "kas_masuk";
ALTER TABLE "_new_kas_keluar" RENAME TO "kas_keluar";
ALTER TABLE "_new_retur" RENAME TO "retur";
ALTER TABLE "_new_top_up" RENAME TO "top_up";
ALTER TABLE "_new_nota_sequence" RENAME TO "nota_sequence";
ALTER TABLE "_new_mutation_request" RENAME TO "mutation_request";

CREATE UNIQUE INDEX "uq_cabang_nama_normalized" ON "cabang" ("nama_normalized");
CREATE UNIQUE INDEX "user_username_key" ON "user" ("username");
CREATE UNIQUE INDEX "uq_sparepart_cabang_kode_normalized" ON "sparepart" ("cabang_id", "kode_normalized");
CREATE UNIQUE INDEX "uq_wallet_cabang_nama_normalized" ON "wallet" ("cabang_id", "nama_normalized");
CREATE UNIQUE INDEX "uq_penjualan_cabang_no_nota" ON "penjualan" ("cabang_id", "no_nota");
CREATE UNIQUE INDEX "uq_service_cabang_no_nota" ON "service" ("cabang_id", "no_nota");
CREATE UNIQUE INDEX "uq_retur_cabang_no_retur" ON "retur" ("cabang_id", "no_retur");
CREATE UNIQUE INDEX "uq_top_up_cabang_no_nota" ON "top_up" ("cabang_id", "no_nota");
CREATE UNIQUE INDEX "uq_kas_masuk_sale_id" ON "kas_masuk" ("sale_id");
CREATE UNIQUE INDEX "uq_kas_masuk_service_id" ON "kas_masuk" ("service_id");
CREATE UNIQUE INDEX "uq_kas_masuk_top_up_id" ON "kas_masuk" ("top_up_id");
CREATE UNIQUE INDEX "uq_kas_masuk_payment_id" ON "kas_masuk" ("payment_id");
CREATE UNIQUE INDEX "uq_kas_keluar_return_id" ON "kas_keluar" ("return_id");

CREATE INDEX "ix_pelanggan_cabang_id" ON "pelanggan" ("cabang_id");
CREATE INDEX "ix_sparepart_cabang_id" ON "sparepart" ("cabang_id");
CREATE INDEX "ix_wallet_cabang_id" ON "wallet" ("cabang_id");
CREATE INDEX "ix_penjualan_cabang_tanggal" ON "penjualan" ("cabang_id", "tanggal");
CREATE INDEX "ix_penjualan_item_penjualan_id" ON "penjualan_item" ("penjualan_id");
CREATE INDEX "ix_penjualan_item_sparepart_id" ON "penjualan_item" ("sparepart_id");
CREATE INDEX "ix_pembayaran_piutang_penjualan_id" ON "pembayaran_piutang" ("penjualan_id");
CREATE INDEX "ix_service_cabang_tanggal" ON "service" ("cabang_id", "tanggal");
CREATE INDEX "ix_service_teknisi_id" ON "service" ("teknisi_id");
CREATE INDEX "ix_service_sparepart_service_id" ON "service_sparepart" ("service_id");
CREATE INDEX "ix_service_sparepart_sparepart_id" ON "service_sparepart" ("sparepart_id");
CREATE INDEX "ix_service_jasa_service_id" ON "service_jasa" ("service_id");
CREATE INDEX "ix_service_jasa_jasa_id" ON "service_jasa" ("jasa_id");
CREATE INDEX "ix_kas_masuk_cabang_tanggal" ON "kas_masuk" ("cabang_id", "tanggal");
CREATE INDEX "ix_kas_keluar_cabang_tanggal" ON "kas_keluar" ("cabang_id", "tanggal");
CREATE INDEX "ix_kas_keluar_wallet_id" ON "kas_keluar" ("wallet_id");
CREATE INDEX "ix_retur_cabang_tanggal" ON "retur" ("cabang_id", "tanggal");
CREATE INDEX "ix_retur_sparepart_id" ON "retur" ("sparepart_id");
CREATE INDEX "ix_top_up_cabang_tanggal" ON "top_up" ("cabang_id", "tanggal");
CREATE INDEX "ix_top_up_wallet_id" ON "top_up" ("wallet_id");

PRAGMA foreign_keys = ON;
