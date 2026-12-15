-- Guardians can choose to show a child's birthday to the church.
ALTER TABLE "children" ADD COLUMN "birthdayShared" BOOLEAN NOT NULL DEFAULT false;
