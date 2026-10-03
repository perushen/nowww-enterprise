-- Linking a WhatsApp conversation to a NOWWW account, so Noah can act for
-- the account holder (Control Room first). The link is made by a one-time
-- code the customer sends from a signed-in session; only its hash is kept.
--
-- Additive: four nullable columns on "WhatsAppThread" and one new table.

-- AlterTable
ALTER TABLE "WhatsAppThread" ADD COLUMN IF NOT EXISTS "flow" JSONB,
ADD COLUMN IF NOT EXISTS "flowAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "linkedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "userId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "WhatsAppLinkCode" (
    "codeHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppLinkCode_pkey" PRIMARY KEY ("codeHash")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppLinkCode_userId_idx" ON "WhatsAppLinkCode"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppThread_userId_idx" ON "WhatsAppThread"("userId");

-- AddForeignKey
ALTER TABLE "WhatsAppThread" ADD CONSTRAINT "WhatsAppThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppLinkCode" ADD CONSTRAINT "WhatsAppLinkCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

