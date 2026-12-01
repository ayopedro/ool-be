-- Department rotas, group leaders and a notification type for rota duties.
-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'ROSTER';

-- AlterTable
ALTER TABLE "groups" ADD COLUMN     "leaderMemberId" TEXT;

-- CreateTable
CREATE TABLE "department_rosters" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "roles" TEXT[],
    "dates" TEXT[],
    "assignments" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_rosters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "department_rosters_departmentId_month_key" ON "department_rosters"("departmentId", "month");

-- CreateIndex
CREATE INDEX "groups_leaderMemberId_idx" ON "groups"("leaderMemberId");

-- AddForeignKey
ALTER TABLE "groups" ADD CONSTRAINT "groups_leaderMemberId_fkey" FOREIGN KEY ("leaderMemberId") REFERENCES "members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_rosters" ADD CONSTRAINT "department_rosters_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Regular services become repeating events on the church calendar, unless the church has already
-- added them. They start in January 2026 and repeat weekly; times are UK time (GMT in January).
INSERT INTO "events" ("id", "title", "description", "date", "times", "startsAt", "startTimezone", "location", "sendReminder", "repeat", "durationMinutes", "skipDates")
SELECT gen_random_uuid()::text, 'Sunday services', 'Two services every Sunday. Join us in person, on the livestream or on Zoom (ID 612 910 0568).', '2026-01-04', '9am – 10:45am & 11am – 1pm', TIMESTAMP '2026-01-04 09:00:00', 'Europe/London', '118-120 Lodge Road, Southampton', false, 'WEEKLY', 240, ARRAY[]::TEXT[]
WHERE NOT EXISTS (SELECT 1 FROM "events" WHERE "repeat" IS NOT NULL AND "departmentId" IS NULL AND "groupId" IS NULL AND "title" ILIKE '%sunday%');

INSERT INTO "events" ("id", "title", "description", "date", "times", "startsAt", "startTimezone", "location", "sendReminder", "repeat", "durationMinutes", "skipDates")
SELECT gen_random_uuid()::text, 'Midweek service', 'Join us in person, on the livestream or on Zoom (ID 612 910 0568).', '2026-01-07', '7pm – 8pm', TIMESTAMP '2026-01-07 19:00:00', 'Europe/London', '118-120 Lodge Road, Southampton', false, 'WEEKLY', 60, ARRAY[]::TEXT[]
WHERE NOT EXISTS (SELECT 1 FROM "events" WHERE "repeat" IS NOT NULL AND "departmentId" IS NULL AND "groupId" IS NULL AND "title" ILIKE '%midweek%');

INSERT INTO "events" ("id", "title", "description", "date", "times", "startsAt", "startTimezone", "location", "sendReminder", "repeat", "durationMinutes", "skipDates")
SELECT gen_random_uuid()::text, 'Prayer hour', 'Pray with us in person, on the livestream or on Zoom (ID 612 910 0568).', '2026-01-02', '6pm – 7pm', TIMESTAMP '2026-01-02 18:00:00', 'Europe/London', '118-120 Lodge Road, Southampton', false, 'WEEKLY', 60, ARRAY[]::TEXT[]
WHERE NOT EXISTS (SELECT 1 FROM "events" WHERE "repeat" IS NOT NULL AND "departmentId" IS NULL AND "groupId" IS NULL AND "title" ILIKE '%prayer%');
