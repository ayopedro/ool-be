-- The main church line and the pastoral care line, alongside the prayer line.
ALTER TABLE "church_settings" ADD COLUMN "churchPhone" TEXT;
ALTER TABLE "church_settings" ADD COLUMN "carePhone" TEXT;
