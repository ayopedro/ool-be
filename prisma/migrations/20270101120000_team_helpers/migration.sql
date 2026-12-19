-- CreateEnum
CREATE TYPE "TeamPermission" AS ENUM ('EVENTS', 'ROTA', 'REQUESTS', 'WALL');

-- AlterTable
ALTER TABLE "fellowship_memberships" ADD COLUMN     "permissions" "TeamPermission"[] DEFAULT ARRAY[]::"TeamPermission"[];

-- AlterTable
ALTER TABLE "group_members" ADD COLUMN     "permissions" "TeamPermission"[] DEFAULT ARRAY[]::"TeamPermission"[];

-- AlterTable
ALTER TABLE "department_memberships" ADD COLUMN     "permissions" "TeamPermission"[] DEFAULT ARRAY[]::"TeamPermission"[];

-- AlterTable
ALTER TABLE "rosters" ADD COLUMN     "fellowshipId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "rosters_fellowshipId_month_key" ON "rosters"("fellowshipId", "month");

-- AddForeignKey
ALTER TABLE "rosters" ADD CONSTRAINT "rosters_fellowshipId_fkey" FOREIGN KEY ("fellowshipId") REFERENCES "fellowships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
