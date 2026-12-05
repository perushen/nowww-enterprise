CREATE TABLE "WhatsAppInbox" (
    "id" TEXT NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "phoneKey" TEXT NOT NULL,
    "phone" TEXT,
    "payload" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "safeToRetry" BOOLEAN NOT NULL DEFAULT false,
    "reviewRequired" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "reply" TEXT,
    "replyPart" INTEGER NOT NULL DEFAULT 0,
    "acted" BOOLEAN NOT NULL DEFAULT false,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "serviceWindowEndsAt" TIMESTAMP(3) NOT NULL,
    "lastError" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppInbox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppInbox_sequence_key" ON "WhatsAppInbox"("sequence");
CREATE INDEX "WhatsAppInbox_status_nextAttemptAt_idx" ON "WhatsAppInbox"("status", "nextAttemptAt");
CREATE INDEX "WhatsAppInbox_phoneKey_sequence_idx" ON "WhatsAppInbox"("phoneKey", "sequence");
CREATE INDEX "WhatsAppInbox_createdAt_idx" ON "WhatsAppInbox"("createdAt");
