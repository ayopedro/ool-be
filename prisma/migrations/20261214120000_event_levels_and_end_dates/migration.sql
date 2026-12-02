-- CreateEnum
CREATE TYPE "EventLevel" AS ENUM ('PARISH', 'AREA', 'ZONE', 'PROVINCE', 'REGION', 'NATIONAL', 'CONTINENTAL', 'GLOBAL');

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "endDate" TEXT,
ADD COLUMN     "level" "EventLevel" NOT NULL DEFAULT 'PARISH';

