-- Reporting posts, comments and people, and blocking members.
-- CreateEnum
CREATE TYPE "ReportTargetKind" AS ENUM ('MEMBER_POST', 'FEED_COMMENT', 'FELLOWSHIP_POST', 'GROUP_POST', 'DEPARTMENT_POST', 'MEMBER');

-- CreateEnum
CREATE TYPE "ReportReason" AS ENUM ('HARASSMENT', 'HATEFUL', 'SEXUAL', 'VIOLENCE', 'SPAM', 'PRIVACY', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "ReportOutcome" AS ENUM ('DISMISSED', 'REMOVED', 'SUSPENDED', 'REMOVED_AND_SUSPENDED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'REPORT';

-- AlterEnum
ALTER TYPE "NotificationTargetKind" ADD VALUE 'REPORT';

-- CreateTable
CREATE TABLE "content_reports" (
    "id" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "targetKind" "ReportTargetKind" NOT NULL,
    "targetId" TEXT NOT NULL,
    "reportedMemberId" TEXT,
    "reason" "ReportReason" NOT NULL,
    "note" TEXT,
    "snapshot" TEXT NOT NULL,
    "context" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "outcome" "ReportOutcome",
    "resolutionNote" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_blocks" (
    "blockerUserId" TEXT NOT NULL,
    "blockedMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_blocks_pkey" PRIMARY KEY ("blockerUserId","blockedMemberId")
);

-- CreateIndex
CREATE INDEX "content_reports_status_createdAt_id_idx" ON "content_reports"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "content_reports_targetKind_targetId_idx" ON "content_reports"("targetKind", "targetId");

-- CreateIndex
CREATE INDEX "content_reports_reportedMemberId_idx" ON "content_reports"("reportedMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "content_reports_reporterUserId_targetKind_targetId_key" ON "content_reports"("reporterUserId", "targetKind", "targetId");

-- CreateIndex
CREATE INDEX "member_blocks_blockedMemberId_idx" ON "member_blocks"("blockedMemberId");

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_reportedMemberId_fkey" FOREIGN KEY ("reportedMemberId") REFERENCES "members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_blocks" ADD CONSTRAINT "member_blocks_blockerUserId_fkey" FOREIGN KEY ("blockerUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_blocks" ADD CONSTRAINT "member_blocks_blockedMemberId_fkey" FOREIGN KEY ("blockedMemberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- New permission: review reports.
INSERT INTO "scopes" ("id", "name")
VALUES (gen_random_uuid()::text, 'reports:manage')
ON CONFLICT ("name") DO NOTHING;

-- Whoever can suspend members can review reports from the start.
INSERT INTO "_PermissionProfileToScope" ("A", "B")
SELECT DISTINCT link."A", reports."id"
FROM "_PermissionProfileToScope" link
JOIN "scopes" granted ON granted."id" = link."B"
  AND granted."name" IN ('member:suspend', 'member:manage')
CROSS JOIN "scopes" reports
WHERE reports."name" = 'reports:manage'
ON CONFLICT DO NOTHING;

INSERT INTO "_RoleToScope" ("A", "B")
SELECT DISTINCT link."A", reports."id"
FROM "_RoleToScope" link
JOIN "scopes" granted ON granted."id" = link."B"
  AND granted."name" IN ('member:suspend', 'member:manage')
CROSS JOIN "scopes" reports
WHERE reports."name" = 'reports:manage'
ON CONFLICT DO NOTHING;
