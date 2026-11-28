CREATE TABLE "groups" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "leader" TEXT NOT NULL,
    "activities" TEXT NOT NULL,
    "image" TEXT,
    "audience" TEXT,
    "hue" TEXT,
    "access" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    CONSTRAINT "groups_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "groups_access_check" CHECK ("access" IN ('open', 'closed', 'information-only'))
);

CREATE TABLE "group_members" (
    "groupId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    CONSTRAINT "group_members_pkey" PRIMARY KEY ("groupId", "memberId")
);

CREATE TABLE "group_join_requests" (
    "groupId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "group_join_requests_pkey" PRIMARY KEY ("groupId", "memberId")
);

CREATE INDEX "group_members_memberId_idx" ON "group_members"("memberId");
CREATE INDEX "group_join_requests_memberId_idx" ON "group_join_requests"("memberId");
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_join_requests" ADD CONSTRAINT "group_join_requests_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_join_requests" ADD CONSTRAINT "group_join_requests_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
