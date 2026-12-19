-- AlterTable
ALTER TABLE "members" ADD COLUMN     "birthDay" SMALLINT,
ADD COLUMN     "birthMonth" SMALLINT,
ADD COLUMN     "encryptedDateOfBirth" TEXT;

-- AlterTable
ALTER TABLE "children" ADD COLUMN     "birthDay" SMALLINT,
ADD COLUMN     "birthMonth" SMALLINT,
ADD COLUMN     "encryptedDateOfBirth" TEXT,
ALTER COLUMN "dateOfBirth" DROP NOT NULL;
