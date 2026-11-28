CREATE TABLE "event_reminders" (
  "eventId" TEXT NOT NULL,
  CONSTRAINT "event_reminders_pkey" PRIMARY KEY ("eventId")
);
ALTER TABLE "event_reminders" ADD CONSTRAINT "event_reminders_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
