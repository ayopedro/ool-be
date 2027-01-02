-- A spouse without an account: their name, and optionally an email to link them once they sign up.
-- AlterTable
ALTER TABLE "members" ADD COLUMN     "spouseEmail" VARCHAR(320),
ADD COLUMN     "spouseFirstName" VARCHAR(30),
ADD COLUMN     "spouseLastName" VARCHAR(30);

-- CreateIndex
CREATE INDEX "members_spouseEmail_idx" ON "members"("spouseEmail");

