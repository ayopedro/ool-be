-- Reasons for giving (tithe, offering, building fund…), each with an optional online
-- payment link (e.g. Barclaycard Pay by Link or Stripe) and bank transfer reference.
ALTER TABLE "church_settings" ADD COLUMN "givingReasons" JSONB NOT NULL DEFAULT '[]';
