-- Featured merchants.
--
-- An operator's editorial choice about placement, not a claim about the
-- merchant. It says "we put this one first", which is true by construction —
-- unlike a rating or a bestseller badge, which would need data we do not have.
--
-- Additive and idempotent. Defaults false, so every existing merchant keeps its
-- current position in the list.

ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "featured" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "Vendor_featured_idx" ON "Vendor"("featured");
