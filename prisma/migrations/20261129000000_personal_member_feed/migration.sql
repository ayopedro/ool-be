CREATE TABLE "member_posts" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "member_posts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "member_posts_createdAt_id_idx" ON "member_posts"("createdAt", "id");
CREATE INDEX "member_posts_authorId_idx" ON "member_posts"("authorId");
ALTER TABLE "member_posts" ADD CONSTRAINT "member_posts_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
