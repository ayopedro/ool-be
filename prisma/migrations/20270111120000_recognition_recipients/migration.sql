-- A recognition can name several people, groups, departments and fellowships, and
-- remembers who gave it (when they were signed in) so they can add to it later.
ALTER TABLE "recognitions" ADD COLUMN "authorUserId" TEXT;
ALTER TABLE "recognitions" ADD CONSTRAINT "recognitions_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "recognition_recipients" (
    "recognitionId" TEXT NOT NULL,
    "type" "RecognitionRecipientType" NOT NULL,
    "recipientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "recognition_recipients_pkey" PRIMARY KEY ("recognitionId","type","recipientId")
);

CREATE INDEX "recognition_recipients_type_recipientId_idx" ON "recognition_recipients"("type", "recipientId");

ALTER TABLE "recognition_recipients" ADD CONSTRAINT "recognition_recipients_recognitionId_fkey" FOREIGN KEY ("recognitionId") REFERENCES "recognitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each existing recognition names one recipient.
INSERT INTO "recognition_recipients" ("recognitionId", "type", "recipientId", "name", "position")
SELECT "id", "recipientType", "recipientId", "recipientName", 0 FROM "recognitions";
