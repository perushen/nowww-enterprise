-- Whether a merchant's pickup point has been confirmed by a human.
--
-- Every pilot store currently sits on a geocode nobody has stood at. Mapbox has
-- no POI record for any of them, and forward geocoding returns confident-looking
-- wrong answers - two different shops both resolve to "Umkomaas Poultry Street".
-- A precise wrong pin is worse than an obviously approximate one, because a
-- driver will trust it.
--
-- Defaults false: every existing merchant is unconfirmed until somebody says
-- otherwise, which is the truthful starting position.

ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "pickupVerified" BOOLEAN NOT NULL DEFAULT false;
