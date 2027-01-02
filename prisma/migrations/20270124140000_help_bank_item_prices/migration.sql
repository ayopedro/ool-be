-- Items in the Help Bank carry a price (0 for free).
ALTER TABLE "help_offers" ADD COLUMN "itemPricePence" INTEGER;
