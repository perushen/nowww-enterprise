CREATE TABLE "PartialAdjustment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "bookingId" TEXT NOT NULL REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "vendorId" TEXT NOT NULL,
  "orderLineId" TEXT NOT NULL REFERENCES "OrderLine"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "unitCents" INTEGER NOT NULL CHECK ("unitCents" > 0),
  "amountCents" INTEGER NOT NULL CHECK ("amountCents" = "unitCents" * "quantity"),
  "currency" TEXT NOT NULL,
  "reason" TEXT NOT NULL CHECK (length("reason") BETWEEN 10 AND 1000),
  "status" TEXT NOT NULL DEFAULT 'PROPOSED' CHECK ("status" IN ('PROPOSED', 'APPROVED', 'PENDING', 'CONFIRMED', 'FAILED', 'DECLINED', 'EXPIRED')),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "provider" TEXT,
  "providerRefundId" TEXT,
  "providerStatus" TEXT,
  "stockReleasedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PartialAdjustment_provider_providerRefundId_key" ON "PartialAdjustment"("provider", "providerRefundId");
CREATE INDEX "PartialAdjustment_bookingId_createdAt_idx" ON "PartialAdjustment"("bookingId", "createdAt");
CREATE INDEX "PartialAdjustment_orderLineId_idx" ON "PartialAdjustment"("orderLineId");
CREATE UNIQUE INDEX "PartialAdjustment_one_active_per_line" ON "PartialAdjustment"("orderLineId") WHERE "status" IN ('PROPOSED', 'APPROVED', 'PENDING', 'FAILED');
