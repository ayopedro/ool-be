-- Standalone quizzes shared by link, and the scope to run them.
-- CreateEnum
CREATE TYPE "ClassQuizStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');

-- CreateTable
CREATE TABLE "class_quizzes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "ClassQuizStatus" NOT NULL DEFAULT 'DRAFT',
    "timeLimitMinutes" INTEGER,
    "closesAt" TIMESTAMP(3),
    "shuffle" BOOLEAN NOT NULL DEFAULT true,
    "openedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_quizzes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_quiz_questions" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "options" TEXT[],
    "correctIndex" INTEGER NOT NULL,
    "explanation" TEXT,

    CONSTRAINT "class_quiz_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_quiz_entries" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "userId" TEXT,
    "guestName" TEXT,
    "guestEmail" TEXT,
    "token" TEXT NOT NULL,
    "layout" JSONB NOT NULL,
    "answers" JSONB,
    "score" INTEGER,
    "total" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),

    CONSTRAINT "class_quiz_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "class_quizzes_code_key" ON "class_quizzes"("code");

-- CreateIndex
CREATE INDEX "class_quiz_questions_quizId_position_idx" ON "class_quiz_questions"("quizId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "class_quiz_entries_token_key" ON "class_quiz_entries"("token");

-- CreateIndex
CREATE INDEX "class_quiz_entries_guestEmail_idx" ON "class_quiz_entries"("guestEmail");

-- CreateIndex
CREATE UNIQUE INDEX "class_quiz_entries_quizId_userId_key" ON "class_quiz_entries"("quizId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "class_quiz_entries_quizId_guestEmail_key" ON "class_quiz_entries"("quizId", "guestEmail");

-- AddForeignKey
ALTER TABLE "class_quiz_questions" ADD CONSTRAINT "class_quiz_questions_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "class_quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_quiz_entries" ADD CONSTRAINT "class_quiz_entries_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "class_quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_quiz_entries" ADD CONSTRAINT "class_quiz_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'quizzes:manage')
ON CONFLICT ("name") DO NOTHING;
