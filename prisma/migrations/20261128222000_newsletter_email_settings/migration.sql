CREATE TABLE "newsletter_email_settings" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "from" TEXT NOT NULL,
  "encryptedApiKey" TEXT,
  "host" TEXT,
  "port" INTEGER,
  "secure" BOOLEAN,
  "encryptedUsername" TEXT,
  "encryptedPassword" TEXT,
  CONSTRAINT "newsletter_email_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "newsletter_email_settings_singleton" CHECK ("id" = 'newsletter'),
  CONSTRAINT "newsletter_email_settings_provider" CHECK ("provider" IN ('sendgrid', 'resend', 'smtp'))
);

ALTER TABLE "newsletter_campaigns" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "auth_email_settings" ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'resend';
ALTER TABLE "auth_email_settings" ADD CONSTRAINT "auth_email_settings_provider" CHECK ("provider" IN ('resend', 'smtp'));
