-- Durable provider payment events.
--
-- Stripe delivers webhooks at least once and not necessarily in order. Until
-- now a replayed or out-of-order event left no trace: duplicate protection
-- relied entirely on the booking's own paymentStatus, a partial refund was
-- silently dropped, and a handler that threw was invisible to an operator.
--
-- Additive only. Nothing existing is altered.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentEventStatus') THEN
        CREATE TYPE "PaymentEventStatus" AS ENUM (
            'RECEIVED',
            'PROCESSED',
            'IGNORED',
            'NEEDS_REVIEW',
            'FAILED'
        );
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "PaymentEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'stripe',
    "providerEventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "bookingId" TEXT,
    "sessionId" TEXT,
    "paymentIntentId" TEXT,
    "amountCents" INTEGER,
    "currency" TEXT,
    "status" "PaymentEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "detail" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- The idempotency guarantee: one row per provider event, enforced by the database.
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentEvent_providerEventId_key"
    ON "PaymentEvent"("providerEventId");
CREATE INDEX IF NOT EXISTS "PaymentEvent_bookingId_receivedAt_idx"
    ON "PaymentEvent"("bookingId", "receivedAt");
CREATE INDEX IF NOT EXISTS "PaymentEvent_status_receivedAt_idx"
    ON "PaymentEvent"("status", "receivedAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PaymentEvent_bookingId_fkey'
    ) THEN
        ALTER TABLE "PaymentEvent"
            ADD CONSTRAINT "PaymentEvent_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END
$$;
