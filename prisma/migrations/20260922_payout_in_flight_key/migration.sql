-- At most one payment in flight per party, enforced by the database.
--
-- Additive: one nullable column and one unique index. No existing row is
-- touched, and every existing row keeps NULL, which the index ignores.
ALTER TABLE "Payout" ADD COLUMN "inFlightKey" TEXT;
CREATE UNIQUE INDEX "Payout_inFlightKey_key" ON "Payout"("inFlightKey");
