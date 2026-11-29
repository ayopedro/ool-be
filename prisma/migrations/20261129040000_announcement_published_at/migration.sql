ALTER TABLE "announcements" ADD COLUMN "publishedAt" TIMESTAMP(3);

CREATE INDEX "announcements_status_publishedAt_idx" ON "announcements"("status", "publishedAt");
