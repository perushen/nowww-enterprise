-- Reward credit as a ledger, and referrals that are earned rather than claimed.
--
-- Not a points column. A mutable balance cannot answer "where did this come
-- from", "when does it expire" or "why did it change", which are exactly the
-- questions a customer asks and an operator has to answer. Credit is therefore a
-- list of signed movements in minor units of rand, a grant is a lot with its own
-- expiry, and a lot's remaining value is derived from the entries that consume it
-- rather than stored where it could drift.
--
-- Referrals pay nothing on a signup: the friend's first order has to complete and
-- the refund window has to pass. `Referral_refereeId_key` is the control that
-- makes double attribution impossible rather than merely unlikely.
--
-- Additive only. No existing column or row is touched.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RewardKind') THEN
        CREATE TYPE "RewardKind" AS ENUM (
            'WELCOME',
            'ORDER_CASHBACK',
            'MISSION',
            'STREAK',
            'REFERRAL_REFERRER',
            'REFERRAL_FRIEND',
            'MERCHANT_PROMO',
            'OPERATOR_GRANT',
            'SERVICE_RECOVERY',
            'REDEMPTION',
            'CLAWBACK',
            'EXPIRY'
        );
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RewardStatus') THEN
        CREATE TYPE "RewardStatus" AS ENUM ('PENDING', 'POSTED', 'RESERVED', 'VOIDED');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RewardFunder') THEN
        CREATE TYPE "RewardFunder" AS ENUM ('PLATFORM', 'MERCHANT');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReferralStatus') THEN
        CREATE TYPE "ReferralStatus" AS ENUM ('PENDING', 'QUALIFIED', 'REWARDED', 'REJECTED');
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "RewardEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'zar',
    "kind" "RewardKind" NOT NULL,
    "status" "RewardStatus" NOT NULL DEFAULT 'POSTED',
    "lotId" TEXT,
    "reason" TEXT NOT NULL,
    "ruleId" TEXT,
    "reference" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "fundedBy" "RewardFunder" NOT NULL DEFAULT 'PLATFORM',
    "vendorId" TEXT,
    "bookingId" TEXT,
    "referralId" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Prisma manages @updatedAt from the client; a database default here would be
    -- drift, because the datamodel does not declare one.
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RewardEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Referral" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "refereeId" TEXT NOT NULL,
    "status" "ReferralStatus" NOT NULL DEFAULT 'PENDING',
    "qualifiedBookingId" TEXT,
    "qualifiedAt" TIMESTAMP(3),
    "rewardedAt" TIMESTAMP(3),
    "rejectedReason" TEXT,
    "riskFlags" JSONB,
    "heldForReview" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "referralCode" TEXT;

-- A handset that changed hands. The one device signal the platform genuinely has.
ALTER TABLE "PushDevice" ADD COLUMN IF NOT EXISTS "sharedFromUserId" TEXT;
ALTER TABLE "PushDevice" ADD COLUMN IF NOT EXISTS "sharedAt" TIMESTAMP(3);

-- The reference is the idempotency guarantee: one grant per rule per cause, and
-- a retried handler cannot pay twice.
CREATE UNIQUE INDEX IF NOT EXISTS "RewardEntry_reference_key" ON "RewardEntry"("reference");
CREATE INDEX IF NOT EXISTS "RewardEntry_userId_status_idx" ON "RewardEntry"("userId", "status");
CREATE INDEX IF NOT EXISTS "RewardEntry_userId_createdAt_idx" ON "RewardEntry"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "RewardEntry_status_expiresAt_idx" ON "RewardEntry"("status", "expiresAt");
CREATE INDEX IF NOT EXISTS "RewardEntry_bookingId_idx" ON "RewardEntry"("bookingId");
CREATE INDEX IF NOT EXISTS "RewardEntry_lotId_idx" ON "RewardEntry"("lotId");

-- One attribution per account for the life of the account.
CREATE UNIQUE INDEX IF NOT EXISTS "Referral_refereeId_key" ON "Referral"("refereeId");
CREATE INDEX IF NOT EXISTS "Referral_referrerId_status_idx" ON "Referral"("referrerId", "status");
CREATE INDEX IF NOT EXISTS "Referral_status_heldForReview_idx" ON "Referral"("status", "heldForReview");
CREATE INDEX IF NOT EXISTS "Referral_code_idx" ON "Referral"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "User_referralCode_key" ON "User"("referralCode");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RewardEntry_userId_fkey') THEN
        ALTER TABLE "RewardEntry"
            ADD CONSTRAINT "RewardEntry_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    -- Self-referencing: a redemption points at the lot it draws down.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RewardEntry_lotId_fkey') THEN
        ALTER TABLE "RewardEntry"
            ADD CONSTRAINT "RewardEntry_lotId_fkey"
            FOREIGN KEY ("lotId") REFERENCES "RewardEntry"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Referral_referrerId_fkey') THEN
        ALTER TABLE "Referral"
            ADD CONSTRAINT "Referral_referrerId_fkey"
            FOREIGN KEY ("referrerId") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Referral_refereeId_fkey') THEN
        ALTER TABLE "Referral"
            ADD CONSTRAINT "Referral_refereeId_fkey"
            FOREIGN KEY ("refereeId") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;
