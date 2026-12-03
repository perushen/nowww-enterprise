ALTER TABLE "Product" ADD COLUMN "stockRemaining" INTEGER;
ALTER TABLE "Product" ADD COLUMN "variantLabel" TEXT;
ALTER TABLE "Product" ADD CONSTRAINT "Product_stockRemaining_nonnegative" CHECK ("stockRemaining" IS NULL OR "stockRemaining" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_variantLabel_bounded" CHECK ("variantLabel" IS NULL OR length("variantLabel") <= 80);
ALTER TABLE "OrderLine" ADD COLUMN "variantSnapshot" TEXT;
CREATE TABLE "InventoryReservation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "bookingId" TEXT NOT NULL REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "productId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "state" TEXT NOT NULL DEFAULT 'HELD' CHECK ("state" IN ('HELD', 'COMMITTED', 'RELEASED')),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "InventoryReservation_bookingId_productId_key" ON "InventoryReservation"("bookingId", "productId");
CREATE INDEX "InventoryReservation_state_expiresAt_idx" ON "InventoryReservation"("state", "expiresAt");
