CREATE TYPE "FeedReactionType" AS ENUM ('LIKE', 'LOVE', 'PRAY', 'CELEBRATE', 'LAUGH');

CREATE TABLE "feed_reactions" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "reaction" "FeedReactionType" NOT NULL,
    "announcementId" TEXT,
    "recognitionId" TEXT,
    "memberPostId" TEXT,
    "fellowshipPostId" TEXT,
    CONSTRAINT "feed_reactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feed_reactions_one_source_check" CHECK (
        num_nonnulls("announcementId", "recognitionId", "memberPostId", "fellowshipPostId") = 1
    )
);

CREATE UNIQUE INDEX "feed_reactions_memberId_announcementId_key" ON "feed_reactions"("memberId", "announcementId");
CREATE UNIQUE INDEX "feed_reactions_memberId_recognitionId_key" ON "feed_reactions"("memberId", "recognitionId");
CREATE UNIQUE INDEX "feed_reactions_memberId_memberPostId_key" ON "feed_reactions"("memberId", "memberPostId");
CREATE UNIQUE INDEX "feed_reactions_memberId_fellowshipPostId_key" ON "feed_reactions"("memberId", "fellowshipPostId");
CREATE INDEX "feed_reactions_announcementId_idx" ON "feed_reactions"("announcementId");
CREATE INDEX "feed_reactions_recognitionId_idx" ON "feed_reactions"("recognitionId");
CREATE INDEX "feed_reactions_memberPostId_idx" ON "feed_reactions"("memberPostId");
CREATE INDEX "feed_reactions_fellowshipPostId_idx" ON "feed_reactions"("fellowshipPostId");

ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_recognitionId_fkey" FOREIGN KEY ("recognitionId") REFERENCES "recognitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_memberPostId_fkey" FOREIGN KEY ("memberPostId") REFERENCES "member_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_fellowshipPostId_fkey" FOREIGN KEY ("fellowshipPostId") REFERENCES "fellowship_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
