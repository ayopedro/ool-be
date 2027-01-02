-- Help Bank: terms people agree to before using it, and who each offer went to (kept private).
ALTER TYPE "HelpOfferStatus" ADD VALUE 'TAKEN';

ALTER TABLE "users" ADD COLUMN "helpBankTermsAcceptedAt" TIMESTAMP(3);

CREATE TABLE "help_handovers" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "recipientUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "help_handovers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "help_handovers_offerId_idx" ON "help_handovers"("offerId");
CREATE INDEX "help_handovers_recipientUserId_idx" ON "help_handovers"("recipientUserId");

ALTER TABLE "help_handovers" ADD CONSTRAINT "help_handovers_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "help_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "help_handovers" ADD CONSTRAINT "help_handovers_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
