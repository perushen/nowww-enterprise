-- Proposal storefronts.
--
-- A merchant may be listed before it has agreed to supply anything, so that the
-- business can be shown its own storefront. Such a listing must never be able to
-- take a real customer's money: the goods are not for sale yet.
--
-- Additive and idempotent. No column is dropped, no row is rewritten, and every
-- existing merchant keeps trading exactly as before because the default is false.

ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "proposalOnly" BOOLEAN NOT NULL DEFAULT false;

-- Free text so an operator can say who the proposal is for and when it lapses.
ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "proposalNote" TEXT;

-- Prepared hot and handed over hot. The customer is told the trip time for these
-- rather than being sold a warm burger as though distance did not matter.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "servedHot" BOOLEAN NOT NULL DEFAULT false;

-- Indicative pricing, i.e. a price nobody at the merchant has confirmed. It is
-- recorded on the row rather than inferred from the vendor, because a store may
-- confirm some of its shelf prices before others.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "priceConfirmed" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS "Vendor_proposalOnly_idx" ON "Vendor"("proposalOnly");
