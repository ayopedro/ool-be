-- Rotas for groups as well as departments, and a record of which duty reminders have gone out.
-- The department rotas table is renamed (keeping its rows) rather than recreated.
ALTER TABLE "department_rosters" RENAME TO "rosters";
ALTER TABLE "rosters" RENAME CONSTRAINT "department_rosters_pkey" TO "rosters_pkey";
ALTER TABLE "rosters" RENAME CONSTRAINT "department_rosters_departmentId_fkey" TO "rosters_departmentId_fkey";
ALTER INDEX "department_rosters_departmentId_month_key" RENAME TO "rosters_departmentId_month_key";

-- AlterTable
ALTER TABLE "rosters" ALTER COLUMN "departmentId" DROP NOT NULL,
ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "remindedDates" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- A rota belongs to exactly one department or group.
ALTER TABLE "rosters" ADD CONSTRAINT "rosters_one_team_check" CHECK (("departmentId" IS NULL) <> ("groupId" IS NULL));

-- CreateIndex
CREATE UNIQUE INDEX "rosters_groupId_month_key" ON "rosters"("groupId", "month");

-- AddForeignKey
ALTER TABLE "rosters" ADD CONSTRAINT "rosters_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
