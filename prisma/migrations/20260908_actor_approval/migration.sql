-- Actor approval lifecycle.
--
-- Registration previously upserted a Vendor or Driver row that was immediately
-- tradeable: a self-registered account could publish a catalogue or go ONLINE
-- and claim paid work with no review. Approval is now explicit state.
--
-- Additive only. Existing rows fall to the SUBMITTED default, which is the
-- fail-closed position: they must be approved by an operator before they can
-- trade or be dispatched.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ApprovalStatus') THEN
        CREATE TYPE "ApprovalStatus" AS ENUM (
            'DRAFT',
            'SUBMITTED',
            'UNDER_REVIEW',
            'APPROVED',
            'REJECTED',
            'SUSPENDED'
        );
    END IF;
END
$$;

ALTER TABLE "Vendor"
    ADD COLUMN IF NOT EXISTS "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    ADD COLUMN IF NOT EXISTS "approvalNote" TEXT,
    ADD COLUMN IF NOT EXISTS "approvalUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS "approvedById" TEXT;

ALTER TABLE "Driver"
    ADD COLUMN IF NOT EXISTS "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    ADD COLUMN IF NOT EXISTS "approvalNote" TEXT,
    ADD COLUMN IF NOT EXISTS "approvalUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS "approvedById" TEXT;

-- Dispatch reads these on every candidate query.
CREATE INDEX IF NOT EXISTS "Driver_approvalStatus_status_idx"
    ON "Driver"("approvalStatus", "status");
CREATE INDEX IF NOT EXISTS "Vendor_approvalStatus_idx"
    ON "Vendor"("approvalStatus");
