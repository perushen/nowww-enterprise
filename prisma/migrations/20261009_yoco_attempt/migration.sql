CREATE TABLE "YocoAttempt" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "linkToken" TEXT NOT NULL,
    "returnOrigin" TEXT NOT NULL,
    "accountKeyHash" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ZAR',
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INITIALIZING',
    "checkoutId" TEXT,
    "checkoutUrl" TEXT,
    "paymentId" TEXT,
    "refundId" TEXT,
    "refundStatus" TEXT,
    "refundRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "YocoAttempt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "YocoAttempt_amount_check" CHECK ("amountCents" >= 200),
    CONSTRAINT "YocoAttempt_currency_check" CHECK ("currency" = 'ZAR'),
    CONSTRAINT "YocoAttempt_mode_check" CHECK ("mode" IN ('test', 'live'))
);
CREATE UNIQUE INDEX "YocoAttempt_bookingId_key" ON "YocoAttempt"("bookingId");
CREATE UNIQUE INDEX "YocoAttempt_requestKey_key" ON "YocoAttempt"("requestKey");
CREATE UNIQUE INDEX "YocoAttempt_linkToken_key" ON "YocoAttempt"("linkToken");
CREATE UNIQUE INDEX "YocoAttempt_checkoutId_key" ON "YocoAttempt"("checkoutId");
CREATE UNIQUE INDEX "YocoAttempt_paymentId_key" ON "YocoAttempt"("paymentId");
CREATE UNIQUE INDEX "YocoAttempt_refundId_key" ON "YocoAttempt"("refundId");
ALTER TABLE "YocoAttempt" ADD CONSTRAINT "YocoAttempt_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
