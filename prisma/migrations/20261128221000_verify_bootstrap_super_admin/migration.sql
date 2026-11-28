UPDATE "users"
SET "emailVerified" = true
WHERE "isSuperAdmin" = true
  AND "emailVerified" = false;
