-- Dates of birth are encrypted in "encryptedDateOfBirth". Refuse to drop the old plaintext
-- column while any row still holds a date there, so none can be lost.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "members" WHERE "dateOfBirth" IS NOT NULL)
    OR EXISTS (SELECT 1 FROM "children" WHERE "dateOfBirth" IS NOT NULL) THEN
    RAISE EXCEPTION 'Some dates of birth are not encrypted yet; deploy the previous release and let it finish encrypting them first';
  END IF;
END $$;

-- AlterTable
ALTER TABLE "members" DROP COLUMN "dateOfBirth";

-- AlterTable
ALTER TABLE "children" DROP COLUMN "dateOfBirth";
