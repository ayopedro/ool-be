-- Photos on group, department and fellowship wall posts.
ALTER TABLE "fellowship_posts" ADD COLUMN "images" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "department_posts" ADD COLUMN "images" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "group_posts" ADD COLUMN "images" TEXT[] DEFAULT ARRAY[]::TEXT[];
