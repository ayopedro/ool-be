-- New members (first-timers) for the follow-up team, and invites to finish an account.
ALTER TYPE "NotificationType" ADD VALUE 'NEWCOMER';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'NEWCOMER';

CREATE TYPE "NewcomerStatus" AS ENUM ('NEW', 'CONTACTED', 'VISITED', 'JOINED', 'NOT_INTERESTED');

CREATE TABLE "newcomers" (
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "area" TEXT,
    "heardFrom" TEXT,
    "interests" TEXT[],
    "prayerRequest" TEXT,
    "message" TEXT,
    "wantsVisit" BOOLEAN NOT NULL DEFAULT false,
    "status" "NewcomerStatus" NOT NULL DEFAULT 'NEW',
    "source" TEXT NOT NULL DEFAULT 'website',
    "createdByUserId" TEXT,
    "assignedToUserId" TEXT,
    "userId" TEXT,
    "invitedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "newcomers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "newcomers_status_createdAt_idx" ON "newcomers"("status", "createdAt");
CREATE INDEX "newcomers_email_idx" ON "newcomers"("email");
ALTER TABLE "newcomers" ADD CONSTRAINT "newcomers_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "newcomer_notes" (
    "id" TEXT NOT NULL,
    "newcomerId" TEXT NOT NULL,
    "authorUserId" TEXT,
    "authorName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "newcomer_notes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "newcomer_notes_newcomerId_createdAt_idx" ON "newcomer_notes"("newcomerId", "createdAt");
ALTER TABLE "newcomer_notes" ADD CONSTRAINT "newcomer_notes_newcomerId_fkey" FOREIGN KEY ("newcomerId") REFERENCES "newcomers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "account_invites" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_invites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "account_invites_tokenHash_key" ON "account_invites"("tokenHash");
CREATE INDEX "account_invites_userId_idx" ON "account_invites"("userId");
ALTER TABLE "account_invites" ADD CONSTRAINT "account_invites_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Permission for the follow-up team.
INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'newcomers:manage')
ON CONFLICT ("name") DO NOTHING;
