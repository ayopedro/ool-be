-- Manual lessons move to the content editor (Sanity). Quizzes and attempts keep their lesson ids
-- but no longer require the lesson to exist in this database.
-- DropForeignKey
ALTER TABLE "quiz_questions" DROP CONSTRAINT "quiz_questions_lessonId_fkey";

-- DropForeignKey
ALTER TABLE "quiz_attempts" DROP CONSTRAINT "quiz_attempts_lessonId_fkey";

