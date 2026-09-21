-- The registration, and the rest of the car, as fields rather than prose.
--
-- Driver onboarding already collects make, model, year, plate and colour. It
-- joined them into one display string for Driver.vehicle and filed the parts
-- under User.address.onboarding.declarations -- a JSON blob, on the wrong row,
-- that no query reaches and the approval queue never selects. So a rider could
-- not be told which car was arriving and an operator could not search by
-- registration after an incident.
--
-- Additive and nullable on purpose: every existing Driver keeps working, and
-- Driver.vehicle stays exactly as it is because it is what screens render
-- today. Backfilling the existing rows would mean parsing that display string,
-- and a parsed guess about which car someone is getting into is worse than a
-- blank that says it is not known.

ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "plate" TEXT;
ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "vehicleMake" TEXT;
ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "vehicleModel" TEXT;
ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "vehicleYear" INTEGER;
ALTER TABLE "Driver" ADD COLUMN IF NOT EXISTS "vehicleColour" TEXT;

CREATE INDEX IF NOT EXISTS "Driver_plate_idx" ON "Driver"("plate");
