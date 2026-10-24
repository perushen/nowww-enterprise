-- Additive test-only payment ownership. No live chain, wallet, FX or provider is enabled.
CREATE TABLE "X402Attempt" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "bookingId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'test' CHECK ("mode" = 'test'),
  "status" TEXT NOT NULL DEFAULT 'PREPARED' CHECK ("status" IN ('PREPARED','VERIFYING','SETTLING','UNKNOWN','SETTLED','PAID','REJECTED')),
  "amountCents" INTEGER NOT NULL CHECK ("amountCents" >= 100),
  "totalCents" INTEGER NOT NULL CHECK ("totalCents" >= "amountCents"),
  "creditCents" INTEGER NOT NULL CHECK ("creditCents" >= 0 AND "creditCents" + "amountCents" = "totalCents"),
  "currency" TEXT NOT NULL DEFAULT 'ZAR' CHECK ("currency" = 'ZAR'),
  "nonce" TEXT NOT NULL CHECK ("nonce" ~ '^0x[0-9a-f]{64}$'),
  "terms" JSONB NOT NULL,
  "termsDigest" TEXT NOT NULL,
  "proofDigest" TEXT,
  "payer" TEXT,
  "transaction" TEXT,
  "receipt" JSONB,
  "detail" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "X402Attempt_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "X402Attempt_settlement_evidence" CHECK ("status" NOT IN ('SETTLED','PAID') OR ("proofDigest" IS NOT NULL AND "payer" IS NOT NULL AND "transaction" IS NOT NULL AND "receipt" IS NOT NULL))
);
CREATE UNIQUE INDEX "X402Attempt_bookingId_key" ON "X402Attempt"("bookingId");
CREATE UNIQUE INDEX "X402Attempt_nonce_key" ON "X402Attempt"("nonce");
CREATE UNIQUE INDEX "X402Attempt_proofDigest_key" ON "X402Attempt"("proofDigest");
CREATE UNIQUE INDEX "X402Attempt_transaction_key" ON "X402Attempt"("transaction");
CREATE INDEX "X402Attempt_status_updatedAt_idx" ON "X402Attempt"("status", "updatedAt");
ALTER TABLE "X402Attempt" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "X402Attempt" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON TABLE "X402Attempt" FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON TABLE "X402Attempt" FROM authenticated; END IF;
END $$;
