-- AlterTable
ALTER TABLE "members" ADD COLUMN     "onboardedAt" TIMESTAMP(3);

-- People already using Oasis Connect don't need the welcome step.
UPDATE "members" SET "onboardedAt" = CURRENT_TIMESTAMP;
