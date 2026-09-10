-- Immutable order lines and an auditable ledger.
--
-- Historical order value was reconstructed from Booking.aiAgentLog, a mutable
-- JSON blob, and money lived in a Float. Merchant value, driver earnings and
-- platform revenue had no record of their own at all.
--
-- Additive only. Booking.total is left in place for legacy readers; totalCents
-- is backfilled from it and becomes the authoritative amount, and reconciliation
-- reports any drift between the two.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LedgerAccount') THEN
        CREATE TYPE "LedgerAccount" AS ENUM ('CUSTOMER', 'MERCHANT', 'DRIVER', 'PLATFORM');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LedgerEntryType') THEN
        CREATE TYPE "LedgerEntryType" AS ENUM (
            'CHARGE',
            'MERCHANDISE',
            'TRANSPORT',
            'DRIVER_EARNING',
            'PLATFORM_FEE',
            'REFUND',
            'ADJUSTMENT'
        );
    END IF;
END
$$;

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "totalCents" INTEGER;

-- Backfill from the existing float. ROUND is the same rule the application uses
-- when it talks to the payment provider, so existing orders keep their value.
UPDATE "Booking" SET "totalCents" = ROUND("total" * 100)::INTEGER WHERE "totalCents" IS NULL;

CREATE TABLE IF NOT EXISTS "OrderLine" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "productId" TEXT,
    "vendorId" TEXT,
    "nameSnapshot" TEXT NOT NULL,
    "categorySnapshot" TEXT,
    "unitCents" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "lineTotalCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LedgerEntry" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "entryType" "LedgerEntryType" NOT NULL,
    "account" "LedgerAccount" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'zar',
    "vendorId" TEXT,
    "driverId" TEXT,
    "reference" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "OrderLine_bookingId_idx" ON "OrderLine"("bookingId");
CREATE INDEX IF NOT EXISTS "OrderLine_vendorId_createdAt_idx" ON "OrderLine"("vendorId", "createdAt");

-- The idempotency guarantee: posting the same movement twice is a no-op.
CREATE UNIQUE INDEX IF NOT EXISTS "LedgerEntry_reference_key" ON "LedgerEntry"("reference");
CREATE INDEX IF NOT EXISTS "LedgerEntry_bookingId_createdAt_idx" ON "LedgerEntry"("bookingId", "createdAt");
CREATE INDEX IF NOT EXISTS "LedgerEntry_account_createdAt_idx" ON "LedgerEntry"("account", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrderLine_bookingId_fkey') THEN
        ALTER TABLE "OrderLine"
            ADD CONSTRAINT "OrderLine_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LedgerEntry_bookingId_fkey') THEN
        ALTER TABLE "LedgerEntry"
            ADD CONSTRAINT "LedgerEntry_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;
