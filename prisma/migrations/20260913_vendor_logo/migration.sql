-- Merchant logos.
--
-- A merchant card and storefront hero should show who the merchant is at a
-- glance. The logo is referenced from the brand's own published source rather
-- than copied, so it stays under the brand's control and is shown as published:
-- not redrawn, recoloured or stretched.
--
-- logoOnDark marks a logo published in white, which is invisible on a light
-- surface and must sit on a dark tile.
--
-- Additive and idempotent. Nullable / false by default, so every existing
-- merchant is unchanged.

ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "logoUrl" TEXT;
ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "logoOnDark" BOOLEAN NOT NULL DEFAULT false;
