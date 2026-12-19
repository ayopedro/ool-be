-- CreateEnum
CREATE TYPE "EmailSuppressionReason" AS ENUM ('BOUNCE', 'COMPLAINT');

-- AlterTable
ALTER TABLE "auth_email_settings" ADD COLUMN     "encryptedAccessKeyId" TEXT,
ADD COLUMN     "encryptedSecretAccessKey" TEXT,
ADD COLUMN     "sesRegion" TEXT;

-- AlterTable
ALTER TABLE "newsletter_email_settings" ADD COLUMN     "encryptedAccessKeyId" TEXT,
ADD COLUMN     "encryptedSecretAccessKey" TEXT,
ADD COLUMN     "sesRegion" TEXT;

-- CreateTable
CREATE TABLE "email_suppressions" (
    "email" TEXT NOT NULL,
    "reason" "EmailSuppressionReason" NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_suppressions_pkey" PRIMARY KEY ("email")
);
