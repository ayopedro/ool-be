-- AlterTable
ALTER TABLE "children" ADD COLUMN     "memberId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "children_memberId_key" ON "children"("memberId");

-- AddForeignKey
ALTER TABLE "children" ADD CONSTRAINT "children_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "members"("id") ON DELETE SET NULL ON UPDATE CASCADE;
