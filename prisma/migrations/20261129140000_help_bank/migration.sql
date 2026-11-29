CREATE TYPE "HelpOfferType" AS ENUM ('ITEM', 'SERVICE', 'ROOM');
CREATE TYPE "HelpOfferStatus" AS ENUM ('PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'DECLINED', 'CLOSED');
CREATE TYPE "HelpRequestStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');

CREATE TABLE "help_offers" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "type" "HelpOfferType" NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "location" TEXT,
    "roomPrice" TEXT,
    "roomAvailability" TEXT,
    "photos" TEXT[],
    "status" "HelpOfferStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "help_offers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "help_interests" (
    "offerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "help_interests_pkey" PRIMARY KEY ("offerId","userId")
);

CREATE TABLE "help_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "status" "HelpRequestStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "help_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "help_offers_status_createdAt_id_idx" ON "help_offers"("status", "createdAt", "id");
CREATE INDEX "help_offers_ownerUserId_idx" ON "help_offers"("ownerUserId");
CREATE INDEX "help_interests_userId_idx" ON "help_interests"("userId");
CREATE INDEX "help_requests_status_createdAt_id_idx" ON "help_requests"("status", "createdAt", "id");
CREATE INDEX "help_requests_userId_idx" ON "help_requests"("userId");

ALTER TABLE "help_offers" ADD CONSTRAINT "help_offers_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "help_interests" ADD CONSTRAINT "help_interests_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "help_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "help_interests" ADD CONSTRAINT "help_interests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "help_requests" ADD CONSTRAINT "help_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "scopes" ("id", "name") VALUES (gen_random_uuid()::text, 'helpbank:moderate')
ON CONFLICT ("name") DO NOTHING;
