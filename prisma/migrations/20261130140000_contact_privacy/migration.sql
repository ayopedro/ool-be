-- Members choose whether other members see their email and phone. Shown by default, as before.
ALTER TABLE "members" ADD COLUMN "emailVisible" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "members" ADD COLUMN "phoneVisible" BOOLEAN NOT NULL DEFAULT true;
