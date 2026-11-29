ALTER TYPE "NotificationType" ADD VALUE 'REACTION';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'MEMBER_POST';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'TESTIMONY';

ALTER TABLE "feed_reactions" ADD COLUMN "testimonyId" TEXT;

ALTER TABLE "feed_reactions" DROP CONSTRAINT "feed_reactions_one_source_check";
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_one_source_check" CHECK (
    num_nonnulls("announcementId", "recognitionId", "memberPostId", "fellowshipPostId", "testimonyId") = 1
);

CREATE UNIQUE INDEX "feed_reactions_memberId_testimonyId_key" ON "feed_reactions"("memberId", "testimonyId");
CREATE INDEX "feed_reactions_testimonyId_idx" ON "feed_reactions"("testimonyId");

ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_testimonyId_fkey" FOREIGN KEY ("testimonyId") REFERENCES "testimonies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
