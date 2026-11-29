ALTER TYPE "NotificationType" ADD VALUE 'COMMENT';

CREATE TABLE "feed_comments" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "announcementId" TEXT,
    "recognitionId" TEXT,
    "memberPostId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feed_comments_one_source" CHECK (num_nonnulls("announcementId", "recognitionId", "memberPostId") = 1)
);

CREATE INDEX "feed_comments_announcementId_createdAt_idx" ON "feed_comments"("announcementId", "createdAt");
CREATE INDEX "feed_comments_recognitionId_createdAt_idx" ON "feed_comments"("recognitionId", "createdAt");
CREATE INDEX "feed_comments_memberPostId_createdAt_idx" ON "feed_comments"("memberPostId", "createdAt");
CREATE INDEX "feed_comments_memberId_idx" ON "feed_comments"("memberId");

ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_recognitionId_fkey" FOREIGN KEY ("recognitionId") REFERENCES "recognitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_memberPostId_fkey" FOREIGN KEY ("memberPostId") REFERENCES "member_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
