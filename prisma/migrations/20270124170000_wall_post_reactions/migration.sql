-- Reactions on group and department wall posts, in the same table as feed reactions.
ALTER TABLE "feed_reactions"
  ADD COLUMN "groupPostId" TEXT,
  ADD COLUMN "departmentPostId" TEXT;

CREATE UNIQUE INDEX "feed_reactions_memberId_groupPostId_key" ON "feed_reactions"("memberId", "groupPostId");
CREATE UNIQUE INDEX "feed_reactions_memberId_departmentPostId_key" ON "feed_reactions"("memberId", "departmentPostId");
CREATE INDEX "feed_reactions_groupPostId_idx" ON "feed_reactions"("groupPostId");
CREATE INDEX "feed_reactions_departmentPostId_idx" ON "feed_reactions"("departmentPostId");

ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_groupPostId_fkey" FOREIGN KEY ("groupPostId") REFERENCES "group_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_departmentPostId_fkey" FOREIGN KEY ("departmentPostId") REFERENCES "department_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
