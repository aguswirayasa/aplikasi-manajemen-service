-- T01 baseline: the inspected legacy SQLite schema. Monetary columns are
-- intentionally FLOAT here; the next migration rebuilds them as INTEGER
-- hundredths without changing legacy IDs or text snapshots.

CREATE TABLE "cabang" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "nama" VARCHAR(100) NOT NULL,
    "alamat" VARCHAR(200),
    "telepon" VARCHAR(20),
    "aktif" BOOLEAN,
    "created_at" DATETIME
);

CREATE TABLE "user" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "username" VARCHAR(80) NOT NULL,
    "password" VARCHAR(200) NOT NULL,
    "nama_lengkap" VARCHAR(100) NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "cabang_id" INTEGER,
    "aktif" BOOLEAN,
    "created_at" DATETIME,
    CONSTRAINT "user_username_key" UNIQUE ("username"),
    CONSTRAINT "user_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "pelanggan" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "nama" VARCHAR(100) NOT NULL,
    "no_hp" VARCHAR(20),
    "alamat" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "created_at" DATETIME,
    CONSTRAINT "pelanggan_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "sparepart" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "kode" VARCHAR(50) NOT NULL,
    "nama" VARCHAR(100) NOT NULL,
    "harga_beli" FLOAT NOT NULL,
    "harga_jual" FLOAT NOT NULL,
    "stok" INTEGER NOT NULL,
    "cabang_id" INTEGER NOT NULL,
    "created_at" DATETIME,
    CONSTRAINT "sparepart_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "jasa_service" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "nama" VARCHAR(100) NOT NULL,
    "harga" FLOAT NOT NULL,
    "created_at" DATETIME
);

CREATE TABLE "wallet" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "nama" VARCHAR(50) NOT NULL,
    "stok_saldo" FLOAT,
    "biaya_admin_default" FLOAT,
    "cabang_id" INTEGER NOT NULL,
    CONSTRAINT "wallet_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "penjualan" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "no_nota" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" VARCHAR(100),
    "total" FLOAT,
    "diskon" FLOAT,
    "laba" FLOAT,
    "status_pembayaran" VARCHAR(20),
    "dibayar" FLOAT,
    "sisa" FLOAT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" VARCHAR(20),
    CONSTRAINT "penjualan_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "penjualan_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "penjualan_item" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "penjualan_id" INTEGER NOT NULL,
    "sparepart_id" INTEGER NOT NULL,
    "jumlah" INTEGER NOT NULL,
    "harga_beli" FLOAT NOT NULL,
    "harga_jual" FLOAT NOT NULL,
    "subtotal" FLOAT NOT NULL,
    "laba" FLOAT NOT NULL,
    CONSTRAINT "penjualan_item_penjualan_id_fkey" FOREIGN KEY ("penjualan_id") REFERENCES "penjualan" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "penjualan_item_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "sparepart" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "pembayaran_piutang" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "penjualan_id" INTEGER NOT NULL,
    "tanggal" DATETIME,
    "nominal" FLOAT NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "pembayaran_piutang_penjualan_id_fkey" FOREIGN KEY ("penjualan_id") REFERENCES "penjualan" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "pembayaran_piutang_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "service" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "no_nota" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" VARCHAR(100) NOT NULL,
    "no_hp" VARCHAR(20),
    "merk_hp" VARCHAR(50),
    "kerusakan" TEXT,
    "teknisi_id" INTEGER,
    "total_jasa" FLOAT,
    "total_sparepart" FLOAT,
    "laba_jasa" FLOAT,
    "laba_sparepart" FLOAT,
    "total" FLOAT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" VARCHAR(20),
    CONSTRAINT "service_teknisi_id_fkey" FOREIGN KEY ("teknisi_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "service_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "service_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "service_sparepart" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "service_id" INTEGER NOT NULL,
    "sparepart_id" INTEGER NOT NULL,
    "jumlah" INTEGER NOT NULL,
    "harga_beli" FLOAT NOT NULL,
    "harga_jual" FLOAT NOT NULL,
    "subtotal" FLOAT NOT NULL,
    "laba" FLOAT NOT NULL,
    CONSTRAINT "service_sparepart_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "service_sparepart_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "sparepart" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "service_jasa" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "service_id" INTEGER NOT NULL,
    "jasa_id" INTEGER NOT NULL,
    "harga" FLOAT NOT NULL,
    CONSTRAINT "service_jasa_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "service_jasa_jasa_id_fkey" FOREIGN KEY ("jasa_id") REFERENCES "jasa_service" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "kas_masuk" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "tanggal" DATETIME,
    "sumber" VARCHAR(50) NOT NULL,
    "referensi_id" INTEGER,
    "nominal" FLOAT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "kas_masuk_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "kas_masuk_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "kas_keluar" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "tanggal" DATETIME,
    "keperluan" VARCHAR(100) NOT NULL,
    "nominal" FLOAT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "kas_keluar_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "kas_keluar_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "retur" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "no_retur" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "tipe" VARCHAR(20) NOT NULL,
    "referensi_id" INTEGER,
    "referensi_tipe" VARCHAR(20),
    "sparepart_id" INTEGER,
    "jumlah" INTEGER NOT NULL,
    "nominal" FLOAT NOT NULL,
    "keterangan" TEXT,
    "cabang_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    CONSTRAINT "retur_sparepart_id_fkey" FOREIGN KEY ("sparepart_id") REFERENCES "sparepart" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "retur_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "retur_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE "top_up" (
    "id" INTEGER NOT NULL PRIMARY KEY,
    "no_nota" VARCHAR(50) NOT NULL,
    "tanggal" DATETIME,
    "pelanggan" VARCHAR(100),
    "wallet_id" INTEGER NOT NULL,
    "nominal" FLOAT NOT NULL,
    "biaya_admin" FLOAT,
    "total_bayar" FLOAT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "cabang_id" INTEGER NOT NULL,
    CONSTRAINT "top_up_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "top_up_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT "top_up_cabang_id_fkey" FOREIGN KEY ("cabang_id") REFERENCES "cabang" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
