-- One chat and one reward ledger, starting from a database that already has two.
--
-- Two branches built chat and a reward ledger at the same time. `20260920_chat`,
-- `20260920_chat_reports` and `20260920_reward_ledger` are the other branch's,
-- and they are already applied to the pilot database. This branch keeps one
-- implementation of each, so those objects have to get out of the way before this
-- branch's can exist: both declared a `Conversation` table and a `RewardEntry`
-- table with different columns, both declared a `RewardKind` enum with different
-- values, and several of their indexes and foreign keys share names exactly.
--
-- WHY THIS MIGRATION EXISTS AT ALL. The three migrations it replaces were written
-- defensively — `CREATE TABLE IF NOT EXISTS`, `IF NOT EXISTS (SELECT 1 FROM
-- pg_type ...)` — and that was the wrong instinct twice over. Against a database
-- that already held the other branch's objects, the guards did not protect
-- anything; they skipped the work and let the migration continue:
--
--     Migration name: 20260920_conversations
--     ERROR: column "kind" does not exist          (42703)
--
-- and, once the colliding objects were moved aside, the same guards matched the
-- moved copies, because `pg_type.typname` and `pg_constraint.conname` are not
-- schema-qualified:
--
--     ERROR: type "RewardKind" does not exist      (42704)
--
-- A guard that can silently decline to create the thing the next statement needs
-- is worse than no guard. So this migration asserts its preconditions and then
-- uses plain DDL: if the database is not in the state it expects, it says so and
-- stops, instead of building something half-shaped.
--
-- NOTHING IS DROPPED. The superseded tables and enums are moved into a `legacy`
-- schema. Moving a table takes its indexes and constraints with it in one
-- statement, which is what frees the names; and if anyone did hold a conversation
-- through the other branch's chat in the hour it was live, those rows are still
-- there to read. Prisma inspects only `public`, so they are invisible to the
-- application and to `migrate diff`.
--
-- To remove them once you are satisfied they are empty:
--     SELECT count(*) FROM legacy."Conversation";   -- expect 0
--     SELECT count(*) FROM legacy."RewardEntry";    -- expect 0
--     DROP SCHEMA legacy CASCADE;

CREATE SCHEMA IF NOT EXISTS legacy;

-- ------------------------------------------------------------------
-- Move the superseded objects out of `public`
-- ------------------------------------------------------------------

DO $$
BEGIN
    -- Tables first. A table carries its own indexes and constraints across, so
    -- this is what releases "Conversation_pkey", "RewardEntry_reference_key",
    -- "RewardEntry_userId_fkey" and the rest of the shared names.
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'ChatReport') THEN
        ALTER TABLE public."ChatReport" SET SCHEMA legacy;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'ChatMessage') THEN
        ALTER TABLE public."ChatMessage" SET SCHEMA legacy;
    END IF;
    -- Shape is the test, not existence: this branch's Conversation has no
    -- "channel" column, so a Conversation that has one is the other branch's.
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'Conversation' AND column_name = 'channel'
    ) THEN
        ALTER TABLE public."Conversation" SET SCHEMA legacy;
    END IF;
    -- Same test for RewardEntry: this branch's has a "status" column.
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'RewardEntry')
       AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'RewardEntry' AND column_name = 'status'
    ) THEN
        ALTER TABLE public."RewardEntry" SET SCHEMA legacy;
    END IF;

    -- Then the enums those tables used. RewardKind is identified by a value only
    -- the other branch's version has.
    IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
               WHERE n.nspname = 'public' AND t.typname = 'ChatChannel') THEN
        ALTER TYPE public."ChatChannel" SET SCHEMA legacy;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
               WHERE n.nspname = 'public' AND t.typname = 'ChatStatus') THEN
        ALTER TYPE public."ChatStatus" SET SCHEMA legacy;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
               WHERE n.nspname = 'public' AND t.typname = 'ChatReportReason') THEN
        ALTER TYPE public."ChatReportReason" SET SCHEMA legacy;
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'RewardKind' AND e.enumlabel = 'ORDER_CREDIT'
    ) THEN
        ALTER TYPE public."RewardKind" SET SCHEMA legacy;
    END IF;
END
$$;

-- ------------------------------------------------------------------
-- Assert the state the rest of this migration is written against
-- ------------------------------------------------------------------

DO $$
DECLARE
    blocker text;
BEGIN
    SELECT string_agg(name, ', ') INTO blocker FROM (
        SELECT 'table ' || tablename AS name FROM pg_tables
        WHERE schemaname = 'public' AND tablename IN ('Conversation', 'ConversationParticipant', 'Message', 'RewardEntry', 'Referral')
        UNION ALL
        SELECT 'type ' || t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
          AND t.typname IN ('ConversationKind', 'ConversationStatus', 'MessageKind', 'RewardKind', 'RewardStatus', 'RewardFunder', 'ReferralStatus')
    ) still_here;

    IF blocker IS NOT NULL THEN
        RAISE EXCEPTION
            'public still holds % — this migration creates these and will not overwrite or silently skip them. Inspect the database before retrying.',
            blocker;
    END IF;
END
$$;

-- ============================================================
-- Role-scoped conversations
--
-- A delivery that cannot be talked about fails at the door. The customer needs
-- to say which gate, the driver needs to say they cannot find the buzzer, and
-- the merchant needs to ask whether 1l instead of 2l is acceptable. Until now
-- none of that existed, so the only channel between two people in the middle of
-- an order was a support case an operator had to read.
--
-- A conversation is derived from a booking rather than requested: one thread per
-- pair per booking, created only once the lifecycle actually puts those two
-- people in contact, and closed again when the job is done.
-- ============================================================

CREATE TYPE "ConversationKind" AS ENUM ('CUSTOMER_DRIVER', 'CUSTOMER_MERCHANT');
CREATE TYPE "ConversationStatus" AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE "MessageKind" AS ENUM ('TEXT', 'SYSTEM', 'CANNED');

CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "kind" "ConversationKind" NOT NULL,
    "status" "ConversationStatus" NOT NULL DEFAULT 'OPEN',
    "closesAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedReason" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "flaggedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConversationParticipant" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "displayName" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReadAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "typingUntil" TIMESTAMP(3),
    "muted" BOOLEAN NOT NULL DEFAULT false,
    "blockedAt" TIMESTAMP(3),
    "leftAt" TIMESTAMP(3),

    CONSTRAINT "ConversationParticipant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "senderId" TEXT,
    "senderType" "ActorType" NOT NULL,
    "kind" "MessageKind" NOT NULL DEFAULT 'TEXT',
    "body" TEXT NOT NULL,
    "redacted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- One thread per pair per booking. This is the constraint that makes "open the
-- conversation" idempotent, so two devices racing cannot create two threads.
CREATE UNIQUE INDEX "Conversation_bookingId_kind_key" ON "Conversation"("bookingId", "kind");
-- The closure sweep reads exactly this.
CREATE INDEX "Conversation_status_closesAt_idx" ON "Conversation"("status", "closesAt");
CREATE INDEX "Conversation_lastMessageAt_idx" ON "Conversation"("lastMessageAt");
CREATE UNIQUE INDEX "ConversationParticipant_conversationId_userId_key" ON "ConversationParticipant"("conversationId", "userId");
CREATE INDEX "ConversationParticipant_userId_idx" ON "ConversationParticipant"("userId");
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");

ALTER TABLE "Conversation"
    ADD CONSTRAINT "Conversation_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConversationParticipant"
    ADD CONSTRAINT "ConversationParticipant_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConversationParticipant"
    ADD CONSTRAINT "ConversationParticipant_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
-- Cascading is deliberate: purging a closed thread must take its messages with
-- it, which is what the retention sweep relies on.
ALTER TABLE "Message"
    ADD CONSTRAINT "Message_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================
-- Reward credit as a ledger, and referrals that are earned rather than claimed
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
-- ============================================================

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
CREATE TYPE "RewardStatus" AS ENUM ('PENDING', 'POSTED', 'RESERVED', 'VOIDED');
CREATE TYPE "RewardFunder" AS ENUM ('PLATFORM', 'MERCHANT');
CREATE TYPE "ReferralStatus" AS ENUM ('PENDING', 'QUALIFIED', 'REWARDED', 'REJECTED');

CREATE TABLE "RewardEntry" (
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

CREATE TABLE "Referral" (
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

-- Genuinely additive, on tables that already exist and keep their rows.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "referralCode" TEXT;
-- A handset that changed hands. The one device signal the platform genuinely has.
ALTER TABLE "PushDevice" ADD COLUMN IF NOT EXISTS "sharedFromUserId" TEXT;
ALTER TABLE "PushDevice" ADD COLUMN IF NOT EXISTS "sharedAt" TIMESTAMP(3);

-- The reference is the idempotency guarantee: one grant per rule per cause, and
-- a retried handler cannot pay twice.
CREATE UNIQUE INDEX "RewardEntry_reference_key" ON "RewardEntry"("reference");
CREATE INDEX "RewardEntry_userId_status_idx" ON "RewardEntry"("userId", "status");
CREATE INDEX "RewardEntry_userId_createdAt_idx" ON "RewardEntry"("userId", "createdAt");
CREATE INDEX "RewardEntry_status_expiresAt_idx" ON "RewardEntry"("status", "expiresAt");
CREATE INDEX "RewardEntry_bookingId_idx" ON "RewardEntry"("bookingId");
CREATE INDEX "RewardEntry_lotId_idx" ON "RewardEntry"("lotId");

-- One attribution per account for the life of the account.
CREATE UNIQUE INDEX "Referral_refereeId_key" ON "Referral"("refereeId");
CREATE INDEX "Referral_referrerId_status_idx" ON "Referral"("referrerId", "status");
CREATE INDEX "Referral_status_heldForReview_idx" ON "Referral"("status", "heldForReview");
CREATE INDEX "Referral_code_idx" ON "Referral"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "User_referralCode_key" ON "User"("referralCode");

ALTER TABLE "RewardEntry"
    ADD CONSTRAINT "RewardEntry_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
-- Self-referencing: a redemption points at the lot it draws down.
ALTER TABLE "RewardEntry"
    ADD CONSTRAINT "RewardEntry_lotId_fkey"
    FOREIGN KEY ("lotId") REFERENCES "RewardEntry"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Referral"
    ADD CONSTRAINT "Referral_referrerId_fkey"
    FOREIGN KEY ("referrerId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Referral"
    ADD CONSTRAINT "Referral_refereeId_fkey"
    FOREIGN KEY ("refereeId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================
-- Reward credit paying part of an order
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
-- Additive. Existing rows default to zero credit, which is what they had.
-- ============================================================

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "creditAppliedCents" INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'LedgerEntryType' AND e.enumlabel = 'REWARD_CREDIT'
    ) THEN
        ALTER TYPE public."LedgerEntryType" ADD VALUE 'REWARD_CREDIT';
    END IF;
END
$$;
