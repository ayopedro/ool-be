ALTER TABLE "groups" ADD COLUMN "slug" TEXT;
CREATE UNIQUE INDEX "groups_slug_key" ON "groups"("slug");

ALTER TABLE "groups" DROP CONSTRAINT "groups_access_check";
ALTER TABLE "groups" ADD CONSTRAINT "groups_access_check"
  CHECK ("access" IN ('', 'open', 'closed', 'information-only'));

ALTER TABLE "departments"
  ADD COLUMN "hue" TEXT,
  ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false;
