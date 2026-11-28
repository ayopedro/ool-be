CREATE TYPE "RecognitionRecipientType" AS ENUM ('MEMBER', 'GROUP');

ALTER TYPE "NotificationType" ADD VALUE 'RECOGNITION';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'RECOGNITION';

CREATE TABLE "recognitions" (
  "id" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "authorName" TEXT,
  "recipientType" "RecognitionRecipientType" NOT NULL,
  "recipientId" TEXT NOT NULL,
  "recipientName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recognitions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "recognitions_createdAt_id_idx" ON "recognitions"("createdAt", "id");

CREATE TABLE "feedback" (
  "id" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "authorName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "feedback_createdAt_id_idx" ON "feedback"("createdAt", "id");

INSERT INTO "scopes" ("id", "name") VALUES (gen_random_uuid()::text, 'feedback:read')
ON CONFLICT ("name") DO NOTHING;
