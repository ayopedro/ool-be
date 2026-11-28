CREATE TYPE "NotificationType" AS ENUM ('ANNOUNCEMENT', 'EVENT_REMINDER', 'FELLOWSHIP_POST', 'FELLOWSHIP_REPLY');
CREATE TYPE "NotificationTargetKind" AS ENUM ('ANNOUNCEMENT', 'EVENT', 'FELLOWSHIP_POST');

CREATE TABLE "notifications" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "NotificationType" NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "targetKind" "NotificationTargetKind" NOT NULL,
  "targetId" TEXT NOT NULL,
  "fellowshipId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3),
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "notifications_userId_type_targetId_key" ON "notifications"("userId", "type", "targetId");
CREATE INDEX "notifications_userId_createdAt_id_idx" ON "notifications"("userId", "createdAt", "id");
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_fellowshipId_fkey" FOREIGN KEY ("fellowshipId") REFERENCES "fellowships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "notification_type_mutes" (
  "userId" TEXT NOT NULL,
  "type" "NotificationType" NOT NULL,
  CONSTRAINT "notification_type_mutes_pkey" PRIMARY KEY ("userId", "type")
);
ALTER TABLE "notification_type_mutes" ADD CONSTRAINT "notification_type_mutes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "notification_fellowship_mutes" (
  "userId" TEXT NOT NULL,
  "fellowshipId" TEXT NOT NULL,
  CONSTRAINT "notification_fellowship_mutes_pkey" PRIMARY KEY ("userId", "fellowshipId")
);
ALTER TABLE "notification_fellowship_mutes" ADD CONSTRAINT "notification_fellowship_mutes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_fellowship_mutes" ADD CONSTRAINT "notification_fellowship_mutes_fellowshipId_fkey" FOREIGN KEY ("fellowshipId") REFERENCES "fellowships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
