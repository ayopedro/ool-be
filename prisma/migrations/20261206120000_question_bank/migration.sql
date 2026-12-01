-- The question bank: questions for the pastor or the Sunday school, and their answers.
-- CreateEnum
CREATE TYPE "QuestionAudience" AS ENUM ('PASTOR', 'SUNDAY_SCHOOL');

-- CreateEnum
CREATE TYPE "QuestionStatus" AS ENUM ('NEW', 'ANSWERED', 'ARCHIVED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'QUESTION_ASKED';
ALTER TYPE "NotificationType" ADD VALUE 'QUESTION_ANSWERED';

-- AlterEnum
ALTER TYPE "NotificationTargetKind" ADD VALUE 'QUESTION';

-- CreateTable
CREATE TABLE "asked_questions" (
    "id" TEXT NOT NULL,
    "audience" "QuestionAudience" NOT NULL,
    "body" TEXT NOT NULL,
    "askerUserId" TEXT,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "askerName" TEXT,
    "askerEmail" TEXT,
    "status" "QuestionStatus" NOT NULL DEFAULT 'NEW',
    "answer" TEXT,
    "answeredAt" TIMESTAMP(3),
    "answeredByUserId" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "publicQuestion" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asked_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asked_questions_audience_status_createdAt_idx" ON "asked_questions"("audience", "status", "createdAt");

-- CreateIndex
CREATE INDEX "asked_questions_published_audience_idx" ON "asked_questions"("published", "audience");

-- CreateIndex
CREATE INDEX "asked_questions_askerUserId_idx" ON "asked_questions"("askerUserId");

-- AddForeignKey
ALTER TABLE "asked_questions" ADD CONSTRAINT "asked_questions_askerUserId_fkey" FOREIGN KEY ("askerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asked_questions" ADD CONSTRAINT "asked_questions_answeredByUserId_fkey" FOREIGN KEY ("answeredByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'questions:pastor')
ON CONFLICT ("name") DO NOTHING;
