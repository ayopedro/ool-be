-- AlterTable
ALTER TABLE "members" ADD COLUMN "ageBandSetOn" DATE;

-- Age ranges already saved start moving on from today.
UPDATE "members" SET "ageBandSetOn" = CURRENT_DATE WHERE "ageBand" IS NOT NULL;

-- No longer used: every age range counts towards the anonymous statistics.
ALTER TABLE "members" DROP COLUMN "ageVisible";
