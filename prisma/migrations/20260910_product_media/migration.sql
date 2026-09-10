-- Product description and imagery.
--
-- A catalogue taken verbatim from a merchant carries the merchant's own wording
-- and its own picture. There was nowhere to put either.
--
-- Additive and idempotent. Both columns are nullable, so every existing product
-- is unchanged and nothing needs backfilling.

ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "description" TEXT;

-- Referenced by URL rather than copied. The imagery belongs to the merchant, so
-- if they withdraw it, it disappears here too.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;
