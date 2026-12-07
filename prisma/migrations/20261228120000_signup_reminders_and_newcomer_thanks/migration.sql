-- Reminders for people who start signing up but don't finish, and a thank-you
-- email for first-time visitors.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "signupRemindedAt" TIMESTAMP(3),
ADD COLUMN     "signupReminders" INTEGER NOT NULL DEFAULT 0;

-- Existing accounts take the time they signed up, where the audit log has it.
UPDATE "users" AS u
SET "createdAt" = s."signedUpAt"
FROM (
  SELECT "userId", MIN("createdAt") AS "signedUpAt"
  FROM "audit_events"
  WHERE "action" = 'signup'
  GROUP BY "userId"
) AS s
WHERE s."userId" = u."id";

-- AlterTable
ALTER TABLE "newcomers" ADD COLUMN     "consentedAt" TIMESTAMP(3),
ADD COLUMN     "thankedAt" TIMESTAMP(3);

-- The website form has always needed their agreement.
UPDATE "newcomers" SET "consentedAt" = "createdAt" WHERE "source" = 'website';

-- CreateIndex
CREATE INDEX "users_isActive_signupReminders_createdAt_idx" ON "users"("isActive", "signupReminders", "createdAt");

-- CreateIndex
CREATE INDEX "newcomers_thankedAt_createdAt_idx" ON "newcomers"("thankedAt", "createdAt");
