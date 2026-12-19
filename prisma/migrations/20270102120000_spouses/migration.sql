-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'SPOUSE';

-- AlterEnum
ALTER TYPE "NotificationTargetKind" ADD VALUE 'SPOUSE';

-- AlterTable
ALTER TABLE "members" ADD COLUMN     "spouseId" TEXT;

-- CreateTable
CREATE TABLE "spouse_requests" (
    "fromMemberId" TEXT NOT NULL,
    "toMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spouse_requests_pkey" PRIMARY KEY ("fromMemberId")
);

-- CreateIndex
CREATE INDEX "spouse_requests_toMemberId_idx" ON "spouse_requests"("toMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "members_spouseId_key" ON "members"("spouseId");

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_spouseId_fkey" FOREIGN KEY ("spouseId") REFERENCES "members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spouse_requests" ADD CONSTRAINT "spouse_requests_fromMemberId_fkey" FOREIGN KEY ("fromMemberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spouse_requests" ADD CONSTRAINT "spouse_requests_toMemberId_fkey" FOREIGN KEY ("toMemberId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
