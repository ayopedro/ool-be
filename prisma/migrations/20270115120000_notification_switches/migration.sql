-- Master switches: off sends nothing, keeping each member's choices underneath.
ALTER TABLE "users" ADD COLUMN "notificationsPaused" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "members" ADD COLUMN "emailsPaused" BOOLEAN NOT NULL DEFAULT false;
