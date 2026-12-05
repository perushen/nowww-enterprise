CREATE TABLE "PaystackAttempt" (
 "id" TEXT NOT NULL,
 "bookingId" TEXT NOT NULL,
 "reference" TEXT NOT NULL,
 "amountCents" INTEGER NOT NULL,
 "currency" TEXT NOT NULL DEFAULT 'ZAR',
 "mode" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'INITIALIZING',
 "checkoutUrl" TEXT,
 "transactionId" TEXT,
 "refundId" TEXT,
 "refundStatus" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "PaystackAttempt_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "PaystackAttempt_amount_check" CHECK ("amountCents" > 0),
 CONSTRAINT "PaystackAttempt_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PaystackAttempt_bookingId_key" ON "PaystackAttempt"("bookingId");
CREATE UNIQUE INDEX "PaystackAttempt_reference_key" ON "PaystackAttempt"("reference");
CREATE UNIQUE INDEX "PaystackAttempt_transactionId_key" ON "PaystackAttempt"("transactionId");
CREATE UNIQUE INDEX "PaystackAttempt_refundId_key" ON "PaystackAttempt"("refundId");
