-- Weekly summary and event reminder emails: members opt in; admins choose when the summary goes.

-- AlterTable
ALTER TABLE "members" ADD COLUMN     "emailEventReminders" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailWeeklySummary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "summarySentOn" TEXT;

-- AlterTable
ALTER TABLE "event_reminders" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "emailedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "member_email_settings" (
    "id" TEXT NOT NULL DEFAULT 'member-emails',
    "summaryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "summaryDay" INTEGER NOT NULL DEFAULT 6,
    "summaryTime" TEXT NOT NULL DEFAULT '18:00',
    "remindersEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_email_settings_pkey" PRIMARY KEY ("id")
);


-- Reminders already sent before emails existed are not emailed now.
UPDATE "event_reminders" SET "emailedAt" = CURRENT_TIMESTAMP;
