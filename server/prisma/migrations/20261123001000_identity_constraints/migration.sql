ALTER TABLE "User" ADD CONSTRAINT "User_auth_source_check" CHECK (
  ("source" = 'LOCAL' AND "directoryId" IS NULL AND "passwordHash" IS NOT NULL)
  OR
  ("source" = 'LDAP' AND "directoryId" IS NOT NULL AND "passwordHash" IS NULL AND NOT "mustChangePassword")
);

ALTER TABLE "User" ADD CONSTRAINT "User_recovery_check" CHECK (
  "recovery" IS NULL OR ("recovery" IS TRUE AND "source" = 'LOCAL' AND "role" = 'ADMIN' AND "active")
);
