-- Children keep their birthday and an age range, not a year of birth. Existing dates are
-- converted at startup (BirthYearRemovalService), which needs the encryption key.
-- CreateEnum
CREATE TYPE "ChildAgeBand" AS ENUM ('UNDER_5', 'AGE_5_10', 'AGE_11_14', 'AGE_15_17');

-- AlterTable
ALTER TABLE "children" ADD COLUMN     "ageBand" "ChildAgeBand",
ADD COLUMN     "ageBandSetOn" DATE;

