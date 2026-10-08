-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "dietaryEvidence" JSONB,
ADD COLUMN     "stockRemaining" INTEGER;

-- CreateTable
CREATE TABLE "CommerceCart" (
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "items" JSONB NOT NULL DEFAULT '[]',
    "constraints" JSONB NOT NULL DEFAULT '{}',
    "sourceHash" TEXT,
    "committedCents" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommerceCart_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ProductAudit" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "previous" JSONB NOT NULL,
    "next" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryHold" (
    "bookingId" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryHold_pkey" PRIMARY KEY ("bookingId")
);

-- CreateIndex
CREATE INDEX "ProductAudit_productId_createdAt_idx" ON "ProductAudit"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryHold_status_expiresAt_idx" ON "InventoryHold"("status", "expiresAt");

-- AddForeignKey
ALTER TABLE "CommerceCart" ADD CONSTRAINT "CommerceCart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryHold" ADD CONSTRAINT "InventoryHold_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Defensive bounds for every writer, including operator stock changes.
ALTER TABLE "Product" ADD CONSTRAINT "Product_stockRemaining_bounds" CHECK ("stockRemaining" IS NULL OR "stockRemaining" BETWEEN 0 AND 1000000);
ALTER TABLE "CommerceCart" ADD CONSTRAINT "CommerceCart_nonnegative" CHECK ("version" >= 0 AND "committedCents" >= 0);
ALTER TABLE "InventoryHold" ADD CONSTRAINT "InventoryHold_status_valid" CHECK ("status" IN ('ACTIVE', 'RELEASED', 'CONSUMED'));
