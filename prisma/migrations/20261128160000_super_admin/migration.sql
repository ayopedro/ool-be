ALTER TABLE "users" ADD COLUMN "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "users_one_super_admin" ON "users" ("isSuperAdmin")
    WHERE "isSuperAdmin" = true;
