ALTER TABLE "groups" ADD COLUMN "isPrivate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "recognitions" ADD COLUMN "hiddenForPrivateGroup" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "audit_events" ADD COLUMN "privateGroup" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "notifications" ADD COLUMN "groupId" TEXT;
UPDATE "notifications" n SET "groupId" = g."id"
FROM "groups" g WHERE n."targetKind" = 'GROUP' AND n."targetId" = g."id";
UPDATE "notifications" n SET "groupId" = e."groupId"
FROM "events" e WHERE n."targetKind" = 'EVENT' AND n."targetId" = e."id" AND e."groupId" IS NOT NULL;
UPDATE "notifications" n SET "groupId" = g."id"
FROM "recognitions" r JOIN "groups" g ON g."id" = r."recipientId"
WHERE n."targetKind" = 'RECOGNITION' AND n."targetId" = r."id" AND r."recipientType" = 'GROUP';
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_groupId_fkey"
FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
