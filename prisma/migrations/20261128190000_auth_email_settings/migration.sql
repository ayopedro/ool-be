CREATE TABLE "auth_email_settings" (
  "id" TEXT NOT NULL,
  "from" TEXT NOT NULL,
  "host" TEXT NOT NULL,
  "port" INTEGER NOT NULL,
  "secure" BOOLEAN NOT NULL,
  "encryptedUsername" TEXT NOT NULL,
  "encryptedPassword" TEXT NOT NULL,
  CONSTRAINT "auth_email_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_email_settings_singleton" CHECK ("id" = 'auth')
);
