-- M3-M4 forward integrity migration.
-- after_hours rebuilt the tables and intentionally left the checks out. This
-- migration adds the two durable fields and restores equivalent write-boundary
-- checks with triggers so existing rows and IDs remain untouched.

PRAGMA foreign_keys = OFF;

ALTER TABLE "kas_masuk"
  ADD COLUMN "wallet_id" INTEGER
  REFERENCES "wallet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mutation_request"
  ADD COLUMN "result_json" TEXT;

CREATE INDEX IF NOT EXISTS "ix_kas_masuk_wallet_id" ON "kas_masuk" ("wallet_id");

-- Keep the three-branch rule active on every database in the sorted chain.
CREATE TRIGGER IF NOT EXISTS "cabang_max_three_before_insert"
BEFORE INSERT ON "cabang"
WHEN (SELECT COUNT(*) FROM "cabang") >= 3
BEGIN
  SELECT RAISE(ABORT, 'maximum three branches');
END;

CREATE TRIGGER IF NOT EXISTS "domain_user_role_insert"
BEFORE INSERT ON "user"
BEGIN
  SELECT RAISE(ABORT, 'invalid user role')
  WHERE NEW."role" NOT IN ('admin', 'kasir', 'teknisi');
END;

CREATE TRIGGER IF NOT EXISTS "domain_user_role_update"
BEFORE UPDATE OF "role" ON "user"
BEGIN
  SELECT RAISE(ABORT, 'invalid user role')
  WHERE NEW."role" NOT IN ('admin', 'kasir', 'teknisi');
END;

CREATE TRIGGER IF NOT EXISTS "domain_sparepart_integrity_insert"
BEFORE INSERT ON "sparepart"
BEGIN
  SELECT RAISE(ABORT, 'invalid sparepart value')
  WHERE NEW."stok" < 0 OR NEW."harga_beli" < 0 OR NEW."harga_jual" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_sparepart_integrity_update"
BEFORE UPDATE OF "stok", "harga_beli", "harga_jual" ON "sparepart"
BEGIN
  SELECT RAISE(ABORT, 'invalid sparepart value')
  WHERE NEW."stok" < 0 OR NEW."harga_beli" < 0 OR NEW."harga_jual" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_jasa_integrity_insert"
BEFORE INSERT ON "jasa_service"
BEGIN
  SELECT RAISE(ABORT, 'invalid service price')
  WHERE NEW."harga" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_jasa_integrity_update"
BEFORE UPDATE OF "harga" ON "jasa_service"
BEGIN
  SELECT RAISE(ABORT, 'invalid service price')
  WHERE NEW."harga" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_wallet_integrity_insert"
BEFORE INSERT ON "wallet"
BEGIN
  SELECT RAISE(ABORT, 'invalid wallet balance')
  WHERE (NEW."stok_saldo" IS NOT NULL AND NEW."stok_saldo" < 0)
     OR (NEW."biaya_admin_default" IS NOT NULL AND NEW."biaya_admin_default" < 0);
END;

CREATE TRIGGER IF NOT EXISTS "domain_wallet_integrity_update"
BEFORE UPDATE OF "stok_saldo", "biaya_admin_default" ON "wallet"
BEGIN
  SELECT RAISE(ABORT, 'invalid wallet balance')
  WHERE (NEW."stok_saldo" IS NOT NULL AND NEW."stok_saldo" < 0)
     OR (NEW."biaya_admin_default" IS NOT NULL AND NEW."biaya_admin_default" < 0);
END;

CREATE TRIGGER IF NOT EXISTS "domain_sale_integrity_insert"
BEFORE INSERT ON "penjualan"
BEGIN
  SELECT RAISE(ABORT, 'invalid sale status')
  WHERE NEW."status_pembayaran" NOT IN ('lunas', 'kasbon')
     OR NEW."status" NOT IN ('selesai', 'dibatalkan');
  SELECT RAISE(ABORT, 'invalid sale money')
  WHERE NEW."total" < 0 OR NEW."diskon" < 0 OR NEW."dibayar" < 0
     OR NEW."sisa" < 0 OR NEW."initial_payment" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_sale_integrity_update"
BEFORE UPDATE OF "status_pembayaran", "status", "total", "diskon", "dibayar", "sisa", "initial_payment" ON "penjualan"
BEGIN
  SELECT RAISE(ABORT, 'invalid sale status')
  WHERE NEW."status_pembayaran" NOT IN ('lunas', 'kasbon')
     OR NEW."status" NOT IN ('selesai', 'dibatalkan');
  SELECT RAISE(ABORT, 'invalid sale money')
  WHERE NEW."total" < 0 OR NEW."diskon" < 0 OR NEW."dibayar" < 0
     OR NEW."sisa" < 0 OR NEW."initial_payment" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_sale_item_integrity_insert"
BEFORE INSERT ON "penjualan_item"
BEGIN
  SELECT RAISE(ABORT, 'invalid sale item')
  WHERE NEW."jumlah" <= 0
     OR NEW."harga_beli" < 0 OR NEW."harga_jual" < 0 OR NEW."subtotal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_sale_item_integrity_update"
BEFORE UPDATE OF "jumlah", "harga_beli", "harga_jual", "subtotal" ON "penjualan_item"
BEGIN
  SELECT RAISE(ABORT, 'invalid sale item')
  WHERE NEW."jumlah" <= 0
     OR NEW."harga_beli" < 0 OR NEW."harga_jual" < 0 OR NEW."subtotal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_payment_integrity_insert"
BEFORE INSERT ON "pembayaran_piutang"
BEGIN
  SELECT RAISE(ABORT, 'invalid payment')
  WHERE NEW."nominal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_payment_integrity_update"
BEFORE UPDATE OF "nominal" ON "pembayaran_piutang"
BEGIN
  SELECT RAISE(ABORT, 'invalid payment')
  WHERE NEW."nominal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_service_integrity_insert"
BEFORE INSERT ON "service"
BEGIN
  SELECT RAISE(ABORT, 'invalid service status')
  WHERE NEW."status" NOT IN ('proses', 'selesai', 'dibatalkan');
  SELECT RAISE(ABORT, 'invalid service money')
  WHERE NEW."total_jasa" < 0 OR NEW."total_sparepart" < 0 OR NEW."total" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_service_integrity_update"
BEFORE UPDATE OF "status", "total_jasa", "total_sparepart", "total" ON "service"
BEGIN
  SELECT RAISE(ABORT, 'invalid service status')
  WHERE NEW."status" NOT IN ('proses', 'selesai', 'dibatalkan');
  SELECT RAISE(ABORT, 'invalid service money')
  WHERE NEW."total_jasa" < 0 OR NEW."total_sparepart" < 0 OR NEW."total" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_service_part_integrity_insert"
BEFORE INSERT ON "service_sparepart"
BEGIN
  SELECT RAISE(ABORT, 'invalid service part')
  WHERE NEW."jumlah" <= 0
     OR NEW."harga_beli" < 0 OR NEW."harga_jual" < 0 OR NEW."subtotal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_service_part_integrity_update"
BEFORE UPDATE OF "jumlah", "harga_beli", "harga_jual", "subtotal" ON "service_sparepart"
BEGIN
  SELECT RAISE(ABORT, 'invalid service part')
  WHERE NEW."jumlah" <= 0
     OR NEW."harga_beli" < 0 OR NEW."harga_jual" < 0 OR NEW."subtotal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_service_jasa_integrity_insert"
BEFORE INSERT ON "service_jasa"
BEGIN
  SELECT RAISE(ABORT, 'invalid service jasa')
  WHERE NEW."harga" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_service_jasa_integrity_update"
BEFORE UPDATE OF "harga" ON "service_jasa"
BEGIN
  SELECT RAISE(ABORT, 'invalid service jasa')
  WHERE NEW."harga" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_kas_masuk_integrity_insert"
BEFORE INSERT ON "kas_masuk"
BEGIN
  SELECT RAISE(ABORT, 'invalid cash-in amount')
  WHERE NEW."nominal" < 0;
  SELECT RAISE(ABORT, 'invalid cash-in origin')
  WHERE NOT (
    NEW."origin" IN ('manual', 'sale', 'service', 'topup', 'payment', 'wallet_adjustment', 'legacy_unresolved')
    AND (
      (NEW."origin" IN ('manual', 'legacy_unresolved')
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'sale'
       AND NEW."sale_id" IS NOT NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'service'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NOT NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'topup'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NOT NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'payment'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NOT NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'wallet_adjustment'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NOT NULL)
    )
  );
END;

CREATE TRIGGER IF NOT EXISTS "domain_kas_masuk_integrity_update"
BEFORE UPDATE OF "origin", "nominal", "sale_id", "service_id", "top_up_id", "payment_id", "wallet_id" ON "kas_masuk"
BEGIN
  SELECT RAISE(ABORT, 'invalid cash-in amount')
  WHERE NEW."nominal" < 0;
  SELECT RAISE(ABORT, 'invalid cash-in origin')
  WHERE NOT (
    NEW."origin" IN ('manual', 'sale', 'service', 'topup', 'payment', 'wallet_adjustment', 'legacy_unresolved')
    AND (
      (NEW."origin" IN ('manual', 'legacy_unresolved')
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'sale'
       AND NEW."sale_id" IS NOT NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'service'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NOT NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'topup'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NOT NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'payment'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NOT NULL
       AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'wallet_adjustment'
       AND NEW."sale_id" IS NULL AND NEW."service_id" IS NULL
       AND NEW."top_up_id" IS NULL AND NEW."payment_id" IS NULL
       AND NEW."wallet_id" IS NOT NULL)
    )
  );
END;

CREATE TRIGGER IF NOT EXISTS "domain_kas_keluar_integrity_insert"
BEFORE INSERT ON "kas_keluar"
BEGIN
  SELECT RAISE(ABORT, 'invalid cash-out amount')
  WHERE NEW."nominal" < 0;
  SELECT RAISE(ABORT, 'invalid cash-out origin')
  WHERE NOT (
    NEW."origin" IN ('manual', 'return', 'wallet_refill', 'wallet_adjustment', 'legacy_unresolved')
    AND (
      (NEW."origin" IN ('manual', 'legacy_unresolved')
       AND NEW."return_id" IS NULL AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'return'
       AND NEW."return_id" IS NOT NULL AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" IN ('wallet_refill', 'wallet_adjustment')
       AND NEW."return_id" IS NULL AND NEW."wallet_id" IS NOT NULL)
    )
  );
END;

CREATE TRIGGER IF NOT EXISTS "domain_kas_keluar_integrity_update"
BEFORE UPDATE OF "origin", "nominal", "return_id", "wallet_id" ON "kas_keluar"
BEGIN
  SELECT RAISE(ABORT, 'invalid cash-out amount')
  WHERE NEW."nominal" < 0;
  SELECT RAISE(ABORT, 'invalid cash-out origin')
  WHERE NOT (
    NEW."origin" IN ('manual', 'return', 'wallet_refill', 'wallet_adjustment', 'legacy_unresolved')
    AND (
      (NEW."origin" IN ('manual', 'legacy_unresolved')
       AND NEW."return_id" IS NULL AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" = 'return'
       AND NEW."return_id" IS NOT NULL AND NEW."wallet_id" IS NULL)
      OR (NEW."origin" IN ('wallet_refill', 'wallet_adjustment')
       AND NEW."return_id" IS NULL AND NEW."wallet_id" IS NOT NULL)
    )
  );
END;

CREATE TRIGGER IF NOT EXISTS "domain_return_integrity_insert"
BEFORE INSERT ON "retur"
BEGIN
  SELECT RAISE(ABORT, 'invalid return')
  WHERE NEW."tipe" NOT IN ('pelanggan', 'supplier')
     OR NEW."jumlah" <= 0 OR NEW."nominal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_return_integrity_update"
BEFORE UPDATE OF "tipe", "jumlah", "nominal" ON "retur"
BEGIN
  SELECT RAISE(ABORT, 'invalid return')
  WHERE NEW."tipe" NOT IN ('pelanggan', 'supplier')
     OR NEW."jumlah" <= 0 OR NEW."nominal" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_topup_integrity_insert"
BEFORE INSERT ON "top_up"
BEGIN
  SELECT RAISE(ABORT, 'invalid top-up')
  WHERE NEW."nominal" < 0 OR NEW."total_bayar" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_topup_integrity_update"
BEFORE UPDATE OF "nominal", "total_bayar" ON "top_up"
BEGIN
  SELECT RAISE(ABORT, 'invalid top-up')
  WHERE NEW."nominal" < 0 OR NEW."total_bayar" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_nota_sequence_integrity_insert"
BEFORE INSERT ON "nota_sequence"
BEGIN
  SELECT RAISE(ABORT, 'invalid receipt sequence')
  WHERE NEW."value" < 0;
END;

CREATE TRIGGER IF NOT EXISTS "domain_nota_sequence_integrity_update"
BEFORE UPDATE OF "value" ON "nota_sequence"
BEGIN
  SELECT RAISE(ABORT, 'invalid receipt sequence')
  WHERE NEW."value" < 0;
END;

PRAGMA foreign_keys = ON;
