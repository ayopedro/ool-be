-- AlterTable
ALTER TABLE "members" ADD COLUMN "title" VARCHAR(30),
ADD COLUMN "addressByTitle" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "emailVisible" SET DEFAULT false,
ALTER COLUMN "phoneVisible" SET DEFAULT false;
