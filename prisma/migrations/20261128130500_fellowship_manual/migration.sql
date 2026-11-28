CREATE TYPE "ManualType" AS ENUM ('FELLOWSHIP', 'SUNDAY_SCHOOL');

CREATE TABLE "manual_lessons" (
    "id" TEXT NOT NULL,
    "type" "ManualType" NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "startYear" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "manual_lessons_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "manual_lessons_position_check" CHECK ("position" >= 0),
    CONSTRAINT "manual_lessons_startYear_check" CHECK ("startYear" BETWEEN 1 AND 9998)
);

CREATE INDEX "manual_lessons_type_startYear_position_createdAt_id_idx" ON "manual_lessons"("type", "startYear", "position", "createdAt", "id");
