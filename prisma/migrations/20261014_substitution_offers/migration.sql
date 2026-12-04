CREATE TABLE "SubstitutionOffer" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "bookingId" TEXT NOT NULL REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "orderLineId" TEXT NOT NULL REFERENCES "OrderLine"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "replacementProductId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "nameSnapshot" TEXT NOT NULL,
  "variantSnapshot" TEXT,
  "unitCents" INTEGER NOT NULL CHECK ("unitCents" > 0),
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "currency" TEXT NOT NULL,
  "reason" TEXT NOT NULL CHECK (length("reason") BETWEEN 10 AND 1000),
  "state" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("state" IN ('PENDING', 'APPROVED', 'DECLINED', 'EXPIRED')),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SubstitutionOffer_bookingId_createdAt_idx" ON "SubstitutionOffer"("bookingId", "createdAt");
CREATE INDEX "SubstitutionOffer_orderLineId_idx" ON "SubstitutionOffer"("orderLineId");
CREATE UNIQUE INDEX "SubstitutionOffer_one_active_or_approved_per_line" ON "SubstitutionOffer"("orderLineId") WHERE "state" IN ('PENDING', 'APPROVED');
