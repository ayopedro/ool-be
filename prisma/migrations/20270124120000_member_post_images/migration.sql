-- Photos on posts to the main feed.
ALTER TABLE "member_posts" ADD COLUMN "images" TEXT[] DEFAULT ARRAY[]::TEXT[];
