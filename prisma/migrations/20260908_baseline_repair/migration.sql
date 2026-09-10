-- Baseline repair.
--
-- 0_init drifted from prisma/schema.prisma: several columns, enum values, the
-- Notification table and two unique indexes were introduced with `prisma db push`
-- and never written back into the migration history. Replaying 0_init and
-- 20260906_transport_lifecycle on an empty database therefore produces a schema
-- the application cannot run against (no Notification table, no ARRIVED status).
--
-- Every statement below is idempotent. On the configured Neon database, which
-- already matches schema.prisma, this migration is a no-op. On a clean database
-- it closes the gap so the recorded history converges on schema.prisma.

-- Enum values added after 0_init was written.
ALTER TYPE "ServiceType" ADD VALUE IF NOT EXISTS 'LIQUOR';
ALTER TYPE "ServiceType" ADD VALUE IF NOT EXISTS 'CANNABIS';
ALTER TYPE "ServiceType" ADD VALUE IF NOT EXISTS 'FASHION';
ALTER TYPE "ServiceType" ADD VALUE IF NOT EXISTS 'BEAUTY';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'ARRIVED';

-- Booking columns added after 0_init was written.
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "paymentProvider" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "ozowTransactionId" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "ozowReference" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "otpCode" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "otpVerified" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS "Booking_ozowTransactionId_key" ON "Booking"("ozowTransactionId");
CREATE UNIQUE INDEX IF NOT EXISTS "Booking_ozowReference_key" ON "Booking"("ozowReference");

-- Notification was never present in 0_init.
CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Notification_userId_read_createdAt_idx"
    ON "Notification"("userId", "read", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'Notification_userId_fkey'
    ) THEN
        ALTER TABLE "Notification"
            ADD CONSTRAINT "Notification_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;
