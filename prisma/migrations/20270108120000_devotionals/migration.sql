-- CreateEnum
CREATE TYPE "DevotionalAudience" AS ENUM ('ADULT', 'TEEN');

-- CreateTable
CREATE TABLE "devotionals" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "audience" "DevotionalAudience" NOT NULL DEFAULT 'ADULT',
    "title" TEXT NOT NULL,
    "memoryVerse" TEXT NOT NULL,
    "memoryVerseText" TEXT NOT NULL,
    "bibleReading" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "pointHeading" TEXT,
    "point" TEXT,
    "bibleInOneYear" TEXT,
    "hymn" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "devotionals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devotionals_audience_date_key" ON "devotionals"("audience", "date");

INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'devotionals:manage')
ON CONFLICT ("name") DO NOTHING;
