-- One WhatsApp conversation and what it is waiting on.
--
-- Additive: one new table, nothing existing is touched.
CREATE TABLE "WhatsAppThread" (
    "phone" TEXT NOT NULL,
    "lastMessageId" TEXT,
    "pendingTool" TEXT,
    "pendingArgs" JSONB,
    "pendingAt" TIMESTAMP(3),
    "pendingSummary" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppThread_pkey" PRIMARY KEY ("phone")
);
