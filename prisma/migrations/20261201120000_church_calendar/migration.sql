-- Church calendar: repeating events, group events and personal calendar links.
CREATE TYPE "EventRepeat" AS ENUM ('WEEKLY', 'FORTNIGHTLY', 'MONTHLY');

ALTER TABLE "events" ADD COLUMN "groupId" TEXT;
ALTER TABLE "events" ADD COLUMN "repeat" "EventRepeat";
ALTER TABLE "events" ADD COLUMN "repeatUntil" TEXT;
ALTER TABLE "events" ADD COLUMN "skipDates" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "events" ADD COLUMN "durationMinutes" INTEGER;
CREATE INDEX "events_groupId_idx" ON "events"("groupId");
ALTER TABLE "events" ADD CONSTRAINT "events_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Special services that replace a regular repeating event on their date.
ALTER TABLE "events" ADD COLUMN "replacesEventId" TEXT;
CREATE INDEX "events_replacesEventId_idx" ON "events"("replacesEventId");
ALTER TABLE "events" ADD CONSTRAINT "events_replacesEventId_fkey" FOREIGN KEY ("replacesEventId") REFERENCES "events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "members" ADD COLUMN "calendarToken" TEXT;
CREATE UNIQUE INDEX "members_calendarToken_key" ON "members"("calendarToken");
