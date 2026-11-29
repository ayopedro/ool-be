ALTER TYPE "NotificationType" ADD VALUE 'DEPARTMENT_POST';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'DEPARTMENT_POST';
ALTER TYPE "NotificationType" ADD VALUE 'MEMBERSHIP';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'GROUP';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'FELLOWSHIP';
ALTER TYPE "NotificationTargetKind" ADD VALUE 'DEPARTMENT';

CREATE TABLE "department_posts" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "parentId" TEXT,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_posts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "department_posts_departmentId_parentId_createdAt_id_idx" ON "department_posts"("departmentId", "parentId", "createdAt", "id");
CREATE INDEX "department_posts_authorId_idx" ON "department_posts"("authorId");

ALTER TABLE "department_posts" ADD CONSTRAINT "department_posts_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_posts" ADD CONSTRAINT "department_posts_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_posts" ADD CONSTRAINT "department_posts_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "department_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
