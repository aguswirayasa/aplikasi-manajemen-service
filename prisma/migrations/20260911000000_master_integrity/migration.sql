-- Enforce the fixed three-branch operating limit at the database write boundary.
-- This protects concurrent writers; the domain layer still returns the Indonesian conflict.
CREATE TRIGGER IF NOT EXISTS "cabang_max_three_before_insert"
BEFORE INSERT ON "cabang"
WHEN (SELECT COUNT(*) FROM "cabang") >= 3
BEGIN
  SELECT RAISE(ABORT, 'maximum three branches');
END;

