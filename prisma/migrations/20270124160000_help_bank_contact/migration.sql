-- How interested people reach the person sharing an offer.
CREATE TYPE "HelpContactMethod" AS ENUM ('EMAIL', 'WHATSAPP');

ALTER TABLE "help_offers"
  ADD COLUMN "contactMethod" "HelpContactMethod" NOT NULL DEFAULT 'EMAIL',
  ADD COLUMN "whatsappNumber" TEXT;
