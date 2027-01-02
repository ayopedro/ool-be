-- Requests for a member who signed up themselves to confirm they are a listed child.
-- CreateTable
CREATE TABLE "child_link_requests" (
    "childId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "child_link_requests_pkey" PRIMARY KEY ("childId")
);

-- CreateIndex
CREATE INDEX "child_link_requests_memberId_idx" ON "child_link_requests"("memberId");

-- AddForeignKey
ALTER TABLE "child_link_requests" ADD CONSTRAINT "child_link_requests_childId_fkey" FOREIGN KEY ("childId") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "child_link_requests" ADD CONSTRAINT "child_link_requests_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "child_link_requests" ADD CONSTRAINT "child_link_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

