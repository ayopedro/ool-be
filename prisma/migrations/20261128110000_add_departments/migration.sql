CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "leaderName" TEXT NOT NULL,
    "leaderMemberId" TEXT,
    "activities" TEXT[] NOT NULL,
    "image" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "departments_slug_key" ON "departments"("slug");

CREATE TABLE "department_memberships" (
    "departmentId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    CONSTRAINT "department_memberships_pkey" PRIMARY KEY ("departmentId", "memberId")
);

CREATE INDEX "department_memberships_memberId_idx" ON "department_memberships"("memberId");

ALTER TABLE "department_memberships" ADD CONSTRAINT "department_memberships_departmentId_fkey"
    FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_memberships" ADD CONSTRAINT "department_memberships_memberId_fkey"
    FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "departments" ADD CONSTRAINT "departments_id_leaderMemberId_fkey"
    FOREIGN KEY ("id", "leaderMemberId") REFERENCES "department_memberships"("departmentId", "memberId") ON DELETE RESTRICT ON UPDATE CASCADE;
