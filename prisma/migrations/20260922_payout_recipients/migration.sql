-- Paying a merchant or a General through the payment provider.
--
-- THE ACCOUNT NUMBER IS DELIBERATELY ABSENT FROM THIS SCHEMA.
--
-- An operator reads the applicant's uploaded bank letter and enters the details
-- once. They go straight to the provider, which returns an opaque code standing
-- for that account, and only the code is stored. The number transits the server
-- once and is never written down. That is the smallest POPIA footprint that
-- still allows an automated transfer, and it is why there is no
-- "accountNumber" column here to protect, leak or encrypt.
--
-- Additive: no existing column is altered or dropped.

-- A transfer that has been handed to the bank but whose outcome is unknown.
-- Adding the value only; nothing in this migration uses it, which is what makes
-- it safe inside the transaction Prisma runs migrations in.
ALTER TYPE "PayoutStatus" ADD VALUE IF NOT EXISTS 'PENDING' BEFORE 'RECORDED';

ALTER TABLE "Payout" ADD COLUMN IF NOT EXISTS "rail" TEXT NOT NULL DEFAULT 'MANUAL';
ALTER TABLE "Payout" ADD COLUMN IF NOT EXISTS "recipientCode" TEXT;
ALTER TABLE "Payout" ADD COLUMN IF NOT EXISTS "transferCode" TEXT;

-- One row per provider transfer. A retry that reuses the reference must not
-- become a second payout.
CREATE UNIQUE INDEX IF NOT EXISTS "Payout_transferCode_key" ON "Payout"("transferCode");

CREATE TABLE IF NOT EXISTS "PayoutRecipient" (
  "id"            TEXT NOT NULL,
  "recipient"     "LedgerAccount" NOT NULL,
  "vendorId"      TEXT,
  "driverId"      TEXT,
  "recipientCode" TEXT NOT NULL,
  "bankName"      TEXT NOT NULL,
  "last4"         TEXT NOT NULL,
  "accountName"   TEXT NOT NULL,
  "currency"      TEXT NOT NULL DEFAULT 'ZAR',
  "createdById"   TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- No DEFAULT: @updatedAt is written by the client on every write, and a
  -- database default here is drift that `prisma migrate diff` fails CI over.
  "updatedAt"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayoutRecipient_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PayoutRecipient_recipientCode_key" ON "PayoutRecipient"("recipientCode");
-- One account per party, updated in place. The history is not lost by that:
-- every Payout stores the recipientCode it actually went to, so a payment made
-- to a previous account still says so.
CREATE UNIQUE INDEX IF NOT EXISTS "PayoutRecipient_vendorId_key" ON "PayoutRecipient"("vendorId");
CREATE UNIQUE INDEX IF NOT EXISTS "PayoutRecipient_driverId_key" ON "PayoutRecipient"("driverId");
CREATE INDEX IF NOT EXISTS "PayoutRecipient_recipient_idx" ON "PayoutRecipient"("recipient");
