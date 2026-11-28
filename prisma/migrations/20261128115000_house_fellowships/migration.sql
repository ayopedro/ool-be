CREATE TYPE "FellowshipMeetingMode" AS ENUM ('ONLINE', 'IN_PERSON', 'HYBRID');

CREATE TABLE "fellowships" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "meetingDayOfWeek" INTEGER NOT NULL,
    "meetingStartTime" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "meetingMode" "FellowshipMeetingMode" NOT NULL,
    "onlineMeetingUrl" TEXT,
    "venueName" TEXT,
    "address" TEXT,
    "leaderMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fellowships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fellowships_meetingDayOfWeek_check" CHECK ("meetingDayOfWeek" BETWEEN 0 AND 6)
);

CREATE TABLE "fellowship_memberships" (
    "fellowshipId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fellowship_memberships_pkey" PRIMARY KEY ("fellowshipId", "memberId")
);

CREATE TABLE "fellowship_membership_requests" (
    "fellowshipId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fellowship_membership_requests_pkey" PRIMARY KEY ("fellowshipId", "memberId")
);

CREATE TABLE "fellowship_posts" (
    "id" TEXT NOT NULL,
    "fellowshipId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "parentId" TEXT,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fellowship_posts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fellowships_slug_key" ON "fellowships"("slug");
CREATE INDEX "fellowships_name_id_idx" ON "fellowships"("name", "id");
CREATE INDEX "fellowships_area_name_id_idx" ON "fellowships"("area", "name", "id");
CREATE INDEX "fellowship_memberships_memberId_idx" ON "fellowship_memberships"("memberId");
CREATE INDEX "fellowship_membership_requests_memberId_idx" ON "fellowship_membership_requests"("memberId");
CREATE INDEX "fellowship_posts_fellowshipId_parentId_createdAt_id_idx" ON "fellowship_posts"("fellowshipId", "parentId", "createdAt", "id");
CREATE INDEX "fellowship_posts_authorId_idx" ON "fellowship_posts"("authorId");

ALTER TABLE "fellowships" ADD CONSTRAINT "fellowships_leaderMemberId_fkey" FOREIGN KEY ("leaderMemberId") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fellowship_memberships" ADD CONSTRAINT "fellowship_memberships_fellowshipId_fkey" FOREIGN KEY ("fellowshipId") REFERENCES "fellowships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fellowship_memberships" ADD CONSTRAINT "fellowship_memberships_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fellowship_membership_requests" ADD CONSTRAINT "fellowship_membership_requests_fellowshipId_fkey" FOREIGN KEY ("fellowshipId") REFERENCES "fellowships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fellowship_membership_requests" ADD CONSTRAINT "fellowship_membership_requests_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fellowship_posts" ADD CONSTRAINT "fellowship_posts_fellowshipId_fkey" FOREIGN KEY ("fellowshipId") REFERENCES "fellowships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fellowship_posts" ADD CONSTRAINT "fellowship_posts_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fellowship_posts" ADD CONSTRAINT "fellowship_posts_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "fellowship_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
