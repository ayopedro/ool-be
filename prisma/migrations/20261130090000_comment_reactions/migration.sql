-- Reactions on feed comments: one per member per comment.
CREATE TABLE "feed_comment_reactions" (
    "commentId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "reaction" "FeedReactionType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comment_reactions_pkey" PRIMARY KEY ("commentId","memberId")
);

CREATE INDEX "feed_comment_reactions_memberId_idx" ON "feed_comment_reactions"("memberId");

ALTER TABLE "feed_comment_reactions" ADD CONSTRAINT "feed_comment_reactions_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "feed_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_comment_reactions" ADD CONSTRAINT "feed_comment_reactions_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
