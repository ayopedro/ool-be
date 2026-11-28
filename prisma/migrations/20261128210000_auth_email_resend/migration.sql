ALTER TABLE "auth_email_settings"
  ALTER COLUMN "host" DROP NOT NULL,
  ALTER COLUMN "port" DROP NOT NULL,
  ALTER COLUMN "secure" DROP NOT NULL,
  ALTER COLUMN "encryptedUsername" DROP NOT NULL,
  ALTER COLUMN "encryptedPassword" DROP NOT NULL,
  ADD COLUMN "encryptedApiKey" TEXT;
