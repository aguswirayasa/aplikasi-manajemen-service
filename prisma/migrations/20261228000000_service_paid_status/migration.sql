-- Service status flow: proses -> selesai -> dibayar.
-- Cash-in is recorded when a service is paid, no longer when it is completed.
DROP TRIGGER IF EXISTS "domain_service_integrity_insert";
DROP TRIGGER IF EXISTS "domain_service_integrity_update";

CREATE TRIGGER "domain_service_integrity_insert"
BEFORE INSERT ON "service"
BEGIN
  SELECT RAISE(ABORT, 'invalid service status')
  WHERE NEW."status" NOT IN ('proses', 'selesai', 'dibayar', 'dibatalkan');
  SELECT RAISE(ABORT, 'invalid service money')
  WHERE NEW."total_jasa" < 0 OR NEW."total_sparepart" < 0 OR NEW."total" < 0;
END;

CREATE TRIGGER "domain_service_integrity_update"
BEFORE UPDATE OF "status", "total_jasa", "total_sparepart", "total" ON "service"
BEGIN
  SELECT RAISE(ABORT, 'invalid service status')
  WHERE NEW."status" NOT IN ('proses', 'selesai', 'dibayar', 'dibatalkan');
  SELECT RAISE(ABORT, 'invalid service money')
  WHERE NEW."total_jasa" < 0 OR NEW."total_sparepart" < 0 OR NEW."total" < 0;
END;

-- Completed services whose cash is already recorded are paid services.
-- The unlinked branch covers legacy cash rows that only carry the old reference.
UPDATE "service"
SET "status" = 'dibayar'
WHERE "status" = 'selesai'
  AND EXISTS (
    SELECT 1 FROM "kas_masuk"
    WHERE "kas_masuk"."service_id" = "service"."id"
       OR ("kas_masuk"."service_id" IS NULL
           AND "kas_masuk"."sumber" = 'service'
           AND "kas_masuk"."referensi_id" = "service"."id")
  );
