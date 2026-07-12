ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "paymentProvider" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "ozowTransactionId" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "ozowReference" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Booking_ozowTransactionId_key" ON "Booking"("ozowTransactionId");
CREATE UNIQUE INDEX IF NOT EXISTS "Booking_ozowReference_key" ON "Booking"("ozowReference");
