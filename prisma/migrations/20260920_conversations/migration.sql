-- Role-scoped conversations.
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
--
-- Additive only. No existing column or row is touched.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ConversationKind') THEN
        CREATE TYPE "ConversationKind" AS ENUM ('CUSTOMER_DRIVER', 'CUSTOMER_MERCHANT');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ConversationStatus') THEN
        CREATE TYPE "ConversationStatus" AS ENUM ('OPEN', 'CLOSED');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MessageKind') THEN
        CREATE TYPE "MessageKind" AS ENUM ('TEXT', 'SYSTEM', 'CANNED');
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "Conversation" (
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

CREATE TABLE IF NOT EXISTS "ConversationParticipant" (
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

CREATE TABLE IF NOT EXISTS "Message" (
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
CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_bookingId_kind_key"
    ON "Conversation"("bookingId", "kind");
-- The closure sweep reads exactly this.
CREATE INDEX IF NOT EXISTS "Conversation_status_closesAt_idx"
    ON "Conversation"("status", "closesAt");
CREATE INDEX IF NOT EXISTS "Conversation_lastMessageAt_idx"
    ON "Conversation"("lastMessageAt");
CREATE UNIQUE INDEX IF NOT EXISTS "ConversationParticipant_conversationId_userId_key"
    ON "ConversationParticipant"("conversationId", "userId");
CREATE INDEX IF NOT EXISTS "ConversationParticipant_userId_idx"
    ON "ConversationParticipant"("userId");
CREATE INDEX IF NOT EXISTS "Message_conversationId_createdAt_idx"
    ON "Message"("conversationId", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Conversation_bookingId_fkey') THEN
        ALTER TABLE "Conversation"
            ADD CONSTRAINT "Conversation_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConversationParticipant_conversationId_fkey') THEN
        ALTER TABLE "ConversationParticipant"
            ADD CONSTRAINT "ConversationParticipant_conversationId_fkey"
            FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ConversationParticipant_userId_fkey') THEN
        ALTER TABLE "ConversationParticipant"
            ADD CONSTRAINT "ConversationParticipant_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    -- Cascading is deliberate: purging a closed thread must take its messages
    -- with it, which is what the retention sweep relies on.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Message_conversationId_fkey') THEN
        ALTER TABLE "Message"
            ADD CONSTRAINT "Message_conversationId_fkey"
            FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END
$$;
