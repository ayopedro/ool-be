-- Events: an opt-out for reminders, a CSR flag, the department that created them,
-- and whether a department event is shared on the church website.
ALTER TABLE "events" ADD COLUMN "sendReminder" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "events" ADD COLUMN "isCsr" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "events" ADD COLUMN "departmentId" TEXT;
CREATE INDEX "events_departmentId_idx" ON "events"("departmentId");
ALTER TABLE "events" ADD CONSTRAINT "events_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "events" ADD COLUMN "showOnWebsite" BOOLEAN NOT NULL DEFAULT false;
