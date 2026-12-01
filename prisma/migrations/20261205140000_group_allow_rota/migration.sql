-- Rotas are opt-in per group. Groups that already have rotas keep them so nothing disappears.
ALTER TABLE "groups" ADD COLUMN "allowRota" BOOLEAN NOT NULL DEFAULT false;
UPDATE "groups" SET "allowRota" = true WHERE "id" IN (SELECT "groupId" FROM "rosters" WHERE "groupId" IS NOT NULL);
