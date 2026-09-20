-- CreateEnum
CREATE TYPE "RewardKind" AS ENUM ('ORDER_CREDIT', 'GOODWILL', 'REDEMPTION', 'REVERSAL', 'CLAWBACK');

-- CreateTable
CREATE TABLE "RewardEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookingId" TEXT,
    "kind" "RewardKind" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'zar',
    "reference" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RewardEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RewardEntry_reference_key" ON "RewardEntry"("reference");

-- CreateIndex
CREATE INDEX "RewardEntry_userId_createdAt_idx" ON "RewardEntry"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "RewardEntry_userId_expiresAt_idx" ON "RewardEntry"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "RewardEntry_bookingId_idx" ON "RewardEntry"("bookingId");

-- AddForeignKey
ALTER TABLE "RewardEntry" ADD CONSTRAINT "RewardEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardEntry" ADD CONSTRAINT "RewardEntry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

