-- Support cases.
--
-- Until now the only way an operator learned something went wrong was by
-- noticing it in the audit trail. That catches what the system can see — a
-- stalled dispatch, a failed refund — and nothing it cannot: a rude driver, a
-- wrong item, a parcel left in the rain, a customer who feels unsafe.
--
-- Additive only.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SupportCategory') THEN
        CREATE TYPE "SupportCategory" AS ENUM (
            'NO_DRIVER',
            'MERCHANT_ISSUE',
            'DELIVERY_ISSUE',
            'PAYMENT_ISSUE',
            'REFUND',
            'SAFETY',
            'LOST_ITEM',
            'INCORRECT_ORDER',
            'APP_PROBLEM',
            'OTHER'
        );
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SupportSeverity') THEN
        CREATE TYPE "SupportSeverity" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'CRITICAL');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SupportStatus') THEN
        CREATE TYPE "SupportStatus" AS ENUM (
            'OPEN',
            'IN_PROGRESS',
            'WAITING_ON_CUSTOMER',
            'RESOLVED',
            'CLOSED'
        );
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "SupportCase" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "bookingId" TEXT,
    "raisedById" TEXT NOT NULL,
    "raisedAs" "ActorType" NOT NULL,
    "category" "SupportCategory" NOT NULL,
    "severity" "SupportSeverity" NOT NULL DEFAULT 'NORMAL',
    "subject" TEXT NOT NULL,
    "status" "SupportStatus" NOT NULL DEFAULT 'OPEN',
    "assignedTo" TEXT,
    "resolution" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Prisma manages @updatedAt from the client. A database default here would
    -- be drift, because the datamodel does not declare one.
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "SupportCase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SupportMessage" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorType" "ActorType" NOT NULL,
    "body" TEXT NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

-- The reference is what someone reads out on a call, so it has to be unique.
CREATE UNIQUE INDEX IF NOT EXISTS "SupportCase_reference_key" ON "SupportCase"("reference");
CREATE INDEX IF NOT EXISTS "SupportCase_status_severity_createdAt_idx"
    ON "SupportCase"("status", "severity", "createdAt");
CREATE INDEX IF NOT EXISTS "SupportCase_raisedById_createdAt_idx"
    ON "SupportCase"("raisedById", "createdAt");
CREATE INDEX IF NOT EXISTS "SupportCase_bookingId_idx" ON "SupportCase"("bookingId");
CREATE INDEX IF NOT EXISTS "SupportMessage_caseId_createdAt_idx"
    ON "SupportMessage"("caseId", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupportCase_bookingId_fkey') THEN
        ALTER TABLE "SupportCase"
            ADD CONSTRAINT "SupportCase_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupportCase_raisedById_fkey') THEN
        ALTER TABLE "SupportCase"
            ADD CONSTRAINT "SupportCase_raisedById_fkey"
            FOREIGN KEY ("raisedById") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupportMessage_caseId_fkey') THEN
        ALTER TABLE "SupportMessage"
            ADD CONSTRAINT "SupportMessage_caseId_fkey"
            FOREIGN KEY ("caseId") REFERENCES "SupportCase"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;

-- Correct an earlier run of this migration that set a default on updatedAt.
ALTER TABLE "SupportCase" ALTER COLUMN "updatedAt" DROP DEFAULT;
