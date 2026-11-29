ALTER TYPE "NotificationType" ADD VALUE 'GROUP_POST';

CREATE TABLE "group_posts" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "parentId" TEXT,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_posts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "group_posts_groupId_parentId_createdAt_id_idx" ON "group_posts"("groupId", "parentId", "createdAt", "id");
CREATE INDEX "group_posts_authorId_idx" ON "group_posts"("authorId");

ALTER TABLE "group_posts" ADD CONSTRAINT "group_posts_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_posts" ADD CONSTRAINT "group_posts_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_posts" ADD CONSTRAINT "group_posts_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "group_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
