-- Append-only booking audit trail.
--
-- Operational history lived in Booking.aiAgentLog, a mutable JSON blob that is
-- overwritten in place. It cannot answer who moved an order, when, or from what
-- state, so a disputed handover or a contested refund had nothing to read.
--
-- Additive only. Nothing writes to this table except inserts.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ActorType') THEN
        CREATE TYPE "ActorType" AS ENUM (
            'CUSTOMER',
            'MERCHANT',
            'DRIVER',
            'OPERATOR',
            'SYSTEM',
            'PROVIDER'
        );
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "BookingEvent" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT,
    "previousState" TEXT,
    "nextState" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BookingEvent_bookingId_createdAt_idx"
    ON "BookingEvent"("bookingId", "createdAt");
CREATE INDEX IF NOT EXISTS "BookingEvent_event_createdAt_idx"
    ON "BookingEvent"("event", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BookingEvent_bookingId_fkey') THEN
        ALTER TABLE "BookingEvent"
            ADD CONSTRAINT "BookingEvent_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;
