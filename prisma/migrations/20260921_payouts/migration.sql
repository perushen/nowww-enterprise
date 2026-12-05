-- What has actually been paid out, as distinct from what is owed.
--
-- The LedgerEntry table allocates each booking's money: a settled booking's
-- entries sum to zero because every cent has an owner, not because anybody has
-- been paid. verify:lifecycle and verify:db both assert that zero. Recording
-- payouts as ledger entries would break it, so payouts live here and the
-- balance is the difference between the two.
--
-- Additive: no existing table or column is touched.

CREATE TYPE "PayoutStatus" AS ENUM ('RECORDED', 'REVERSED');

CREATE TABLE "Payout" (
  "id"           TEXT NOT NULL,
  "recipient"    "LedgerAccount" NOT NULL,
  "vendorId"     TEXT,
  "driverId"     TEXT,
  "amountCents"  INTEGER NOT NULL,
  "currency"     TEXT NOT NULL DEFAULT 'zar',
  "reference"    TEXT NOT NULL,
  "status"       "PayoutStatus" NOT NULL DEFAULT 'RECORDED',
  "recordedById" TEXT NOT NULL,
  "paidAt"       TIMESTAMP(3) NOT NULL,
  "note"         TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

-- The idempotency key. Recording the same bank transfer twice must not
-- double-count it away from what a merchant is still owed.
CREATE UNIQUE INDEX "Payout_reference_key" ON "Payout"("reference");
CREATE INDEX "Payout_vendorId_paidAt_idx" ON "Payout"("vendorId", "paidAt");
CREATE INDEX "Payout_driverId_paidAt_idx" ON "Payout"("driverId", "paidAt");
CREATE INDEX "Payout_status_idx" ON "Payout"("status");
