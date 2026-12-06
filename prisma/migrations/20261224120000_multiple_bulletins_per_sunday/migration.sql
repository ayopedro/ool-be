-- A Sunday can have several bulletins, such as one for each service.
-- DropIndex
DROP INDEX "bulletins_sundayDate_key";

-- CreateIndex
CREATE INDEX "bulletins_sundayDate_idx" ON "bulletins"("sundayDate");
