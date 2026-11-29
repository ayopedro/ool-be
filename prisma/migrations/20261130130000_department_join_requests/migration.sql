CREATE TABLE "department_join_requests" (
    "departmentId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_join_requests_pkey" PRIMARY KEY ("departmentId","memberId")
);

CREATE INDEX "department_join_requests_memberId_idx" ON "department_join_requests"("memberId");

ALTER TABLE "department_join_requests" ADD CONSTRAINT "department_join_requests_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_join_requests" ADD CONSTRAINT "department_join_requests_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
