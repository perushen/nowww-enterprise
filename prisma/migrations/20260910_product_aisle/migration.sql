-- Shop aisles.
--
-- Distinct from category on purpose. category decides what a basket IS —
-- commerceType maps it to GROCERY, BEAUTY or FASHION and a basket must be one of
-- them — so putting an aisle name in it would drop the product out of the
-- catalogue altogether. aisle is how a shopper navigates, and a customer can put
-- a burger and a cooldrink in one basket because both stay category grocery.
--
-- Additive and idempotent. Nullable, so existing products are untouched.

ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "aisle" TEXT;

CREATE INDEX IF NOT EXISTS "Product_aisle_idx" ON "Product"("aisle");
