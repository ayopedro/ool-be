CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'PUBLISHED');

CREATE TABLE "events" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "date" TEXT NOT NULL,
    "times" TEXT NOT NULL,
    "location" TEXT,
    "imageUrl" TEXT,
    "imageAlt" TEXT,
    "calendarUrl" TEXT,
    "registrationUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "announcements" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "date" TEXT,
    "location" TEXT,
    "imageUrl" TEXT,
    "imageAlt" TEXT,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "announcements_status_createdAt_idx" ON "announcements"("status", "createdAt");
CREATE INDEX "announcements_eventId_idx" ON "announcements"("eventId");
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_eventId_fkey"
    FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
