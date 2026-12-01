-- AlterEnum
ALTER TYPE "AnnouncementStatus" ADD VALUE 'PENDING_APPROVAL';

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'PUBLISHED');

-- AlterTable
ALTER TABLE "events" ADD COLUMN "status" "EventStatus" NOT NULL DEFAULT 'PUBLISHED';

-- CreateIndex
CREATE INDEX "events_status_idx" ON "events"("status");

-- Permission to publish announcements and events directly.
INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'content:publish')
ON CONFLICT ("name") DO NOTHING;

-- Keep publishing working for everyone who could publish before.
INSERT INTO "_PermissionProfileToScope" ("A", "B")
SELECT DISTINCT pp."A", (SELECT "id" FROM "scopes" WHERE "name" = 'content:publish')
FROM "_PermissionProfileToScope" pp
JOIN "scopes" s ON s."id" = pp."B"
WHERE s."name" IN ('announcements:write', 'events:write')
ON CONFLICT DO NOTHING;

INSERT INTO "_RoleToScope" ("A", "B")
SELECT DISTINCT r."A", (SELECT "id" FROM "scopes" WHERE "name" = 'content:publish')
FROM "_RoleToScope" r
JOIN "scopes" s ON s."id" = r."B"
WHERE s."name" IN ('announcements:write', 'events:write')
ON CONFLICT DO NOTHING;
