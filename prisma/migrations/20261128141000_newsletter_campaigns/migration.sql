CREATE TYPE "NewsletterDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'ACCEPTED', 'UNKNOWN', 'SKIPPED');

CREATE TABLE "newsletter_campaigns" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "revision" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "html" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "newsletter_campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "newsletter_deliveries" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "subscriberId" TEXT NOT NULL,
  "consentNonce" TEXT NOT NULL,
  "status" "NewsletterDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attemptId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "newsletter_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "newsletter_deliveries_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "newsletter_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "newsletter_deliveries_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "newsletter_subscribers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "newsletter_deliveries_campaignId_subscriberId_key" ON "newsletter_deliveries"("campaignId", "subscriberId");
CREATE INDEX "newsletter_deliveries_status_updatedAt_idx" ON "newsletter_deliveries"("status", "updatedAt");

CREATE TABLE "newsletter_retries" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "newsletter_retries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "newsletter_retries_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "newsletter_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
