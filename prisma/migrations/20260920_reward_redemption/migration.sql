-- Reward credit paying part of an order.
--
-- `creditAppliedCents` is deliberately separate from `totalCents` rather than
-- subtracted from it. The order is still worth what it is worth: the merchant is
-- paid in full for the goods, the immutable order lines still add up to what the
-- customer agreed to, and the platform funds the difference. Subtracting the
-- credit from the total would quietly make the merchant absorb a discount they
-- never agreed to, and would leave the ledger unable to balance.
--
-- `REWARD_CREDIT` is the ledger entry for the part the platform funded, so a
-- settled booking still sums to zero and reconciliation can tell the difference
-- between money a customer paid and credit the platform gave.
--
-- Additive only. Existing rows default to zero credit, which is what they had.

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "creditAppliedCents" INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'LedgerEntryType' AND e.enumlabel = 'REWARD_CREDIT'
    ) THEN
        ALTER TYPE "LedgerEntryType" ADD VALUE 'REWARD_CREDIT';
    END IF;
END
$$;
