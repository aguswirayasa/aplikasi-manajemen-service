-- Ruang lingkup: the system has only two roles, admin (owner) and teknisi.
-- Existing kasir accounts become teknisi and their sessions are revoked.
UPDATE "user"
SET "role" = 'teknisi', "auth_version" = "auth_version" + 1
WHERE "role" = 'kasir';

DROP TRIGGER IF EXISTS "domain_user_role_insert";
DROP TRIGGER IF EXISTS "domain_user_role_update";

CREATE TRIGGER "domain_user_role_insert"
BEFORE INSERT ON "user"
BEGIN
  SELECT RAISE(ABORT, 'invalid user role')
  WHERE NEW."role" NOT IN ('admin', 'teknisi');
END;

CREATE TRIGGER "domain_user_role_update"
BEFORE UPDATE OF "role" ON "user"
BEGIN
  SELECT RAISE(ABORT, 'invalid user role')
  WHERE NEW."role" NOT IN ('admin', 'teknisi');
END;
