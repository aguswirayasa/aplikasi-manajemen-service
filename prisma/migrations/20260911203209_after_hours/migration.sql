-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_kas_keluar" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tanggal" DATETIME,
    "keperluan" TEXT NOT NULL,
    "nominal" BIGINT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "origin" TEXT NOT NULL DEFAULT 'manual',
    "return_id" INTEGER,
    "wallet_id" INTEGER,
    CONSTRAINT "kas_keluar_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_keluar_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_keluar_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "retur" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_keluar_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_kas_keluar" ("cabang_id", "id", "keperluan", "keterangan", "nominal", "origin", "return_id", "tanggal", "user_id", "wallet_id") SELECT "cabang_id", "id", "keperluan", "keterangan", "nominal", "origin", "return_id", "tanggal", "user_id", "wallet_id" FROM "kas_keluar";
DROP TABLE "kas_keluar";
ALTER TABLE "new_kas_keluar" RENAME TO "kas_keluar";
CREATE UNIQUE INDEX "kas_keluar_return_id_key" ON "kas_keluar"("return_id");
CREATE INDEX "ix_kas_keluar_cabang_tanggal" ON "kas_keluar"("cabang_id", "tanggal");
CREATE INDEX "ix_kas_keluar_wallet_id" ON "kas_keluar"("wallet_id");
CREATE TABLE "new_kas_masuk" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tanggal" DATETIME,
    "sumber" TEXT NOT NULL,
    "referensi_id" INTEGER,
    "nominal" BIGINT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "origin" TEXT NOT NULL DEFAULT 'legacy_unresolved',
    "sale_id" INTEGER,
    "service_id" INTEGER,
    "top_up_id" INTEGER,
    "payment_id" INTEGER,
    CONSTRAINT "kas_masuk_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_masuk_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_masuk_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "penjualan" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_masuk_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_masuk_top_up_id_fkey" FOREIGN KEY ("top_up_id") REFERENCES "top_up" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "kas_masuk_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "pembayaran_piutang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_kas_masuk" ("cabang_id", "id", "keterangan", "nominal", "origin", "payment_id", "referensi_id", "sale_id", "service_id", "sumber", "tanggal", "top_up_id", "user_id") SELECT "cabang_id", "id", "keterangan", "nominal", "origin", "payment_id", "referensi_id", "sale_id", "service_id", "sumber", "tanggal", "top_up_id", "user_id" FROM "kas_masuk";
DROP TABLE "kas_masuk";
ALTER TABLE "new_kas_masuk" RENAME TO "kas_masuk";
CREATE UNIQUE INDEX "kas_masuk_sale_id_key" ON "kas_masuk"("sale_id");
CREATE UNIQUE INDEX "kas_masuk_service_id_key" ON "kas_masuk"("service_id");
CREATE UNIQUE INDEX "kas_masuk_top_up_id_key" ON "kas_masuk"("top_up_id");
CREATE UNIQUE INDEX "kas_masuk_payment_id_key" ON "kas_masuk"("payment_id");
CREATE INDEX "ix_kas_masuk_cabang_tanggal" ON "kas_masuk"("cabang_id", "tanggal");
CREATE TABLE "new_mutation_request" (
    "actor_id" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "result_id" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("actor_id", "key"),
    CONSTRAINT "mutation_request_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_mutation_request" ("actor_id", "created_at", "key", "kind", "payload_hash", "result_id") SELECT "actor_id", "created_at", "key", "kind", "payload_hash", "result_id" FROM "mutation_request";
DROP TABLE "mutation_request";
ALTER TABLE "new_mutation_request" RENAME TO "mutation_request";
CREATE TABLE "new_nota_sequence" (
    "branch_id" INTEGER NOT NULL,
    "prefix" TEXT NOT NULL,
    "business_date" TEXT NOT NULL,
    "value" INTEGER NOT NULL,

    PRIMARY KEY ("branch_id", "prefix", "business_date"),
    CONSTRAINT "nota_sequence_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_nota_sequence" ("branch_id", "business_date", "prefix", "value") SELECT "branch_id", "business_date", "prefix", "value" FROM "nota_sequence";
DROP TABLE "nota_sequence";
ALTER TABLE "new_nota_sequence" RENAME TO "nota_sequence";
CREATE TABLE "new_pelanggan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nama" TEXT NOT NULL,
    "no_hp" TEXT,
    "alamat" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "created_at" DATETIME,
    CONSTRAINT "pelanggan_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_pelanggan" ("alamat", "cabang_id", "created_at", "id", "nama", "no_hp") SELECT "alamat", "cabang_id", "created_at", "id", "nama", "no_hp" FROM "pelanggan";
DROP TABLE "pelanggan";
ALTER TABLE "new_pelanggan" RENAME TO "pelanggan";
CREATE INDEX "ix_pelanggan_cabang_id" ON "pelanggan"("cabang_id");
CREATE TABLE "new_pembayaran_piutang" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "penjualan_id" INTEGER NOT NULL,
    "tanggal" DATETIME,
    "nominal" BIGINT NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "pembayaran_piutang_penjualan_id_fkey" FOREIGN KEY ("penjualan_id") REFERENCES "penjualan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "pembayaran_piutang_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_pembayaran_piutang" ("id", "nominal", "penjualan_id", "tanggal", "user_id") SELECT "id", "nominal", "penjualan_id", "tanggal", "user_id" FROM "pembayaran_piutang";
DROP TABLE "pembayaran_piutang";
ALTER TABLE "new_pembayaran_piutang" RENAME TO "pembayaran_piutang";
CREATE INDEX "ix_pembayaran_piutang_penjualan_id" ON "pembayaran_piutang"("penjualan_id");
CREATE TABLE "new_penjualan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_nota" TEXT NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" TEXT,
    "total" BIGINT NOT NULL DEFAULT 0,
    "diskon" BIGINT NOT NULL DEFAULT 0,
    "laba" BIGINT NOT NULL DEFAULT 0,
    "status_pembayaran" TEXT NOT NULL DEFAULT 'lunas',
    "dibayar" BIGINT NOT NULL DEFAULT 0,
    "sisa" BIGINT NOT NULL DEFAULT 0,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'selesai',
    "initial_payment" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "penjualan_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "penjualan_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_penjualan" ("cabang_id", "dibayar", "diskon", "id", "initial_payment", "laba", "no_nota", "pelanggan", "sisa", "status", "status_pembayaran", "tanggal", "total", "user_id") SELECT "cabang_id", "dibayar", "diskon", "id", "initial_payment", "laba", "no_nota", "pelanggan", "sisa", "status", "status_pembayaran", "tanggal", "total", "user_id" FROM "penjualan";
DROP TABLE "penjualan";
ALTER TABLE "new_penjualan" RENAME TO "penjualan";
CREATE INDEX "ix_penjualan_cabang_tanggal" ON "penjualan"("cabang_id", "tanggal");
CREATE UNIQUE INDEX "uq_penjualan_cabang_no_nota" ON "penjualan"("cabang_id", "no_nota");
CREATE TABLE "new_penjualan_item" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "penjualan_id" INTEGER NOT NULL,
    "sparepart_id" INTEGER NOT NULL,
    "jumlah" INTEGER NOT NULL,
    "harga_beli" BIGINT NOT NULL,
    "harga_jual" BIGINT NOT NULL,
    "subtotal" BIGINT NOT NULL,
    "laba" BIGINT NOT NULL,
    CONSTRAINT "penjualan_item_penjualan_id_fkey" FOREIGN KEY ("penjualan_id") REFERENCES "penjualan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "penjualan_item_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "sparepart" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_penjualan_item" ("harga_beli", "harga_jual", "id", "jumlah", "laba", "penjualan_id", "sparepart_id", "subtotal") SELECT "harga_beli", "harga_jual", "id", "jumlah", "laba", "penjualan_id", "sparepart_id", "subtotal" FROM "penjualan_item";
DROP TABLE "penjualan_item";
ALTER TABLE "new_penjualan_item" RENAME TO "penjualan_item";
CREATE INDEX "ix_penjualan_item_penjualan_id" ON "penjualan_item"("penjualan_id");
CREATE INDEX "ix_penjualan_item_sparepart_id" ON "penjualan_item"("sparepart_id");
CREATE TABLE "new_retur" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_retur" TEXT NOT NULL,
    "tanggal" DATETIME,
    "tipe" TEXT NOT NULL,
    "referensi_id" INTEGER,
    "referensi_tipe" TEXT,
    "sparepart_id" INTEGER,
    "jumlah" INTEGER NOT NULL,
    "nominal" BIGINT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "retur_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "retur_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "retur_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "sparepart" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_retur" ("cabang_id", "id", "jumlah", "keterangan", "no_retur", "nominal", "referensi_id", "referensi_tipe", "sparepart_id", "tanggal", "tipe", "user_id") SELECT "cabang_id", "id", "jumlah", "keterangan", "no_retur", "nominal", "referensi_id", "referensi_tipe", "sparepart_id", "tanggal", "tipe", "user_id" FROM "retur";
DROP TABLE "retur";
ALTER TABLE "new_retur" RENAME TO "retur";
CREATE INDEX "ix_retur_cabang_tanggal" ON "retur"("cabang_id", "tanggal");
CREATE INDEX "ix_retur_sparepart_id" ON "retur"("sparepart_id");
CREATE UNIQUE INDEX "uq_retur_cabang_no_retur" ON "retur"("cabang_id", "no_retur");
CREATE TABLE "new_service" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_nota" TEXT NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" TEXT NOT NULL,
    "no_hp" TEXT,
    "merk_hp" TEXT,
    "kerusakan" TEXT,
    "teknisi_id" INTEGER,
    "total_jasa" BIGINT NOT NULL DEFAULT 0,
    "total_sparepart" BIGINT NOT NULL DEFAULT 0,
    "laba_jasa" BIGINT NOT NULL DEFAULT 0,
    "laba_sparepart" BIGINT NOT NULL DEFAULT 0,
    "total" BIGINT NOT NULL DEFAULT 0,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proses',
    CONSTRAINT "service_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "service_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "service_teknisi_id_fkey" FOREIGN KEY ("teknisi_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_service" ("cabang_id", "id", "kerusakan", "laba_jasa", "laba_sparepart", "merk_hp", "no_hp", "no_nota", "pelanggan", "status", "tanggal", "teknisi_id", "total", "total_jasa", "total_sparepart", "user_id") SELECT "cabang_id", "id", "kerusakan", "laba_jasa", "laba_sparepart", "merk_hp", "no_hp", "no_nota", "pelanggan", "status", "tanggal", "teknisi_id", "total", "total_jasa", "total_sparepart", "user_id" FROM "service";
DROP TABLE "service";
ALTER TABLE "new_service" RENAME TO "service";
CREATE INDEX "ix_service_cabang_tanggal" ON "service"("cabang_id", "tanggal");
CREATE INDEX "ix_service_teknisi_id" ON "service"("teknisi_id");
CREATE UNIQUE INDEX "uq_service_cabang_no_nota" ON "service"("cabang_id", "no_nota");
CREATE TABLE "new_service_jasa" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "service_id" INTEGER NOT NULL,
    "jasa_id" INTEGER NOT NULL,
    "harga" BIGINT NOT NULL,
    CONSTRAINT "service_jasa_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "service_jasa_jasa_id_fkey" FOREIGN KEY ("jasa_id") REFERENCES "jasa_service" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_service_jasa" ("harga", "id", "jasa_id", "service_id") SELECT "harga", "id", "jasa_id", "service_id" FROM "service_jasa";
DROP TABLE "service_jasa";
ALTER TABLE "new_service_jasa" RENAME TO "service_jasa";
CREATE INDEX "ix_service_jasa_service_id" ON "service_jasa"("service_id");
CREATE INDEX "ix_service_jasa_jasa_id" ON "service_jasa"("jasa_id");
CREATE TABLE "new_service_sparepart" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "service_id" INTEGER NOT NULL,
    "sparepart_id" INTEGER NOT NULL,
    "jumlah" INTEGER NOT NULL,
    "harga_beli" BIGINT NOT NULL,
    "harga_jual" BIGINT NOT NULL,
    "subtotal" BIGINT NOT NULL,
    "laba" BIGINT NOT NULL,
    CONSTRAINT "service_sparepart_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "service_sparepart_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "sparepart" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_service_sparepart" ("harga_beli", "harga_jual", "id", "jumlah", "laba", "service_id", "sparepart_id", "subtotal") SELECT "harga_beli", "harga_jual", "id", "jumlah", "laba", "service_id", "sparepart_id", "subtotal" FROM "service_sparepart";
DROP TABLE "service_sparepart";
ALTER TABLE "new_service_sparepart" RENAME TO "service_sparepart";
CREATE INDEX "ix_service_sparepart_service_id" ON "service_sparepart"("service_id");
CREATE INDEX "ix_service_sparepart_sparepart_id" ON "service_sparepart"("sparepart_id");
CREATE TABLE "new_sparepart" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kode" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "harga_beli" BIGINT NOT NULL,
    "harga_jual" BIGINT NOT NULL,
    "stok" INTEGER NOT NULL,
    "cabang_id" INTEGER NOT NULL,
    "created_at" DATETIME,
    "kode_normalized" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "sparepart_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_sparepart" ("cabang_id", "created_at", "harga_beli", "harga_jual", "id", "kode", "kode_normalized", "nama", "stok") SELECT "cabang_id", "created_at", "harga_beli", "harga_jual", "id", "kode", "kode_normalized", "nama", "stok" FROM "sparepart";
DROP TABLE "sparepart";
ALTER TABLE "new_sparepart" RENAME TO "sparepart";
CREATE INDEX "ix_sparepart_cabang_id" ON "sparepart"("cabang_id");
CREATE UNIQUE INDEX "uq_sparepart_cabang_kode_normalized" ON "sparepart"("cabang_id", "kode_normalized");
CREATE TABLE "new_top_up" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "no_nota" TEXT NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" TEXT,
    "wallet_id" INTEGER NOT NULL,
    "nominal" BIGINT NOT NULL,
    "biaya_admin" BIGINT NOT NULL DEFAULT 0,
    "total_bayar" BIGINT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "cabang_id" INTEGER NOT NULL,
    CONSTRAINT "top_up_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "top_up_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "top_up_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_top_up" ("biaya_admin", "cabang_id", "id", "no_nota", "nominal", "pelanggan", "tanggal", "total_bayar", "user_id", "wallet_id") SELECT "biaya_admin", "cabang_id", "id", "no_nota", "nominal", "pelanggan", "tanggal", "total_bayar", "user_id", "wallet_id" FROM "top_up";
DROP TABLE "top_up";
ALTER TABLE "new_top_up" RENAME TO "top_up";
CREATE INDEX "ix_top_up_cabang_tanggal" ON "top_up"("cabang_id", "tanggal");
CREATE INDEX "ix_top_up_wallet_id" ON "top_up"("wallet_id");
CREATE UNIQUE INDEX "uq_top_up_cabang_no_nota" ON "top_up"("cabang_id", "no_nota");
CREATE TABLE "new_user" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "nama_lengkap" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "cabang_id" INTEGER,
    "aktif" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME,
    "auth_version" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "user_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_user" ("aktif", "auth_version", "cabang_id", "created_at", "id", "nama_lengkap", "password", "role", "username") SELECT "aktif", "auth_version", "cabang_id", "created_at", "id", "nama_lengkap", "password", "role", "username" FROM "user";
DROP TABLE "user";
ALTER TABLE "new_user" RENAME TO "user";
CREATE UNIQUE INDEX "user_username_key" ON "user"("username");
CREATE TABLE "new_wallet" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nama" TEXT NOT NULL,
    "stok_saldo" BIGINT,
    "biaya_admin_default" BIGINT,
    "cabang_id" INTEGER NOT NULL,
    "nama_normalized" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "wallet_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_wallet" ("biaya_admin_default", "cabang_id", "id", "nama", "nama_normalized", "stok_saldo") SELECT "biaya_admin_default", "cabang_id", "id", "nama", "nama_normalized", "stok_saldo" FROM "wallet";
DROP TABLE "wallet";
ALTER TABLE "new_wallet" RENAME TO "wallet";
CREATE INDEX "ix_wallet_cabang_id" ON "wallet"("cabang_id");
CREATE UNIQUE INDEX "uq_wallet_cabang_nama_normalized" ON "wallet"("cabang_id", "nama_normalized");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
