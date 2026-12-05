-- Dispatch offers with deadlines.
--
-- Dispatch was a pull model: every eligible driver saw every job and the first
-- to press accept won. That cannot express "nobody took it", so an order no
-- driver wanted sat in a false "finding a driver" state indefinitely, with no
-- escalation and no refund.
--
-- Additive only. Existing bookings get dispatchOpenedAt from the moment they
-- became claimable where that is knowable, and NULL otherwise, which the sweep
-- treats as "not yet dispatching" rather than "overdue".

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OfferStatus') THEN
        CREATE TYPE "OfferStatus" AS ENUM (
            'OFFERED',
            'ACCEPTED',
            'REJECTED',
            'EXPIRED',
            'SUPERSEDED'
        );
    END IF;
END
$$;

ALTER TABLE "Booking"
    ADD COLUMN IF NOT EXISTS "dispatchOpenedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "dispatchWave" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "DispatchOffer" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "wave" INTEGER NOT NULL DEFAULT 1,
    "status" "OfferStatus" NOT NULL DEFAULT 'OFFERED',
    "offeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "DispatchOffer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DispatchOffer_bookingId_status_idx" ON "DispatchOffer"("bookingId", "status");
CREATE INDEX IF NOT EXISTS "DispatchOffer_driverId_status_idx" ON "DispatchOffer"("driverId", "status");
CREATE INDEX IF NOT EXISTS "DispatchOffer_status_expiresAt_idx" ON "DispatchOffer"("status", "expiresAt");

-- One offer per driver per wave: a repeated sweep cannot spam the same driver.
CREATE UNIQUE INDEX IF NOT EXISTS "DispatchOffer_bookingId_driverId_wave_key"
    ON "DispatchOffer"("bookingId", "driverId", "wave");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DispatchOffer_bookingId_fkey') THEN
        ALTER TABLE "DispatchOffer"
            ADD CONSTRAINT "DispatchOffer_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DispatchOffer_driverId_fkey') THEN
        ALTER TABLE "DispatchOffer"
            ADD CONSTRAINT "DispatchOffer_driverId_fkey"
            FOREIGN KEY ("driverId") REFERENCES "Driver"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;

-- Backfill the payment timestamp for orders already settled, so the merchant
-- clock has something to measure from. createdAt is the closest honest proxy
-- available; nothing more precise was recorded at the time.
UPDATE "Booking" SET "paidAt" = "createdAt"
WHERE "paidAt" IS NULL AND "paymentStatus" = 'PAID';
