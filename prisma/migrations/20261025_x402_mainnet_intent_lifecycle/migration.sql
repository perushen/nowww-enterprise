-- Additive private records for future real-money x402. NOT payment activation.
CREATE TABLE "X402MainnetIntent" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "bookingId" TEXT NOT NULL,
 "userId" TEXT NOT NULL,
 "network" TEXT NOT NULL DEFAULT 'eip155:8453' CHECK ("network" = 'eip155:8453'),
 "asset" TEXT NOT NULL CHECK (lower("asset") = lower('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')),
 "receiver" TEXT NOT NULL CHECK ("receiver" ~ '^0x[0-9a-fA-F]{40}$'),
 "payer" TEXT,
 "nonce" TEXT NOT NULL CHECK ("nonce" ~ '^0x[0-9a-fA-F]{64}$'),
 "amountAtomic" TEXT NOT NULL CHECK ("amountAtomic" ~ '^[1-9][0-9]{0,77}$'),
 "amountCents" INTEGER NOT NULL CHECK ("amountCents" >= 100),
 "totalCents" INTEGER NOT NULL,
 "creditCents" INTEGER NOT NULL DEFAULT 0,
 "currency" TEXT NOT NULL DEFAULT 'ZAR' CHECK ("currency" = 'ZAR'),
 "quoteSource" TEXT NOT NULL,
 "quoteObservedAt" TIMESTAMP(3) NOT NULL,
 "quoteExpiresAt" TIMESTAMP(3) NOT NULL,
 "termsDigest" TEXT NOT NULL,
 "terms" JSONB NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PREPARED' CHECK ("status" IN ('PREPARED','VERIFYING','SETTLING','UNKNOWN','SETTLED','PAID','REJECTED')),
 "proofDigest" TEXT,
 "transaction" TEXT,
 "settlementReceipt" JSONB,
 "detail" TEXT,
 "expiresAt" TIMESTAMP(3) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "X402MainnetIntent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "X402MainnetIntent_money" CHECK ("creditCents" >= 0 AND "totalCents" = "amountCents" + "creditCents"),
 CONSTRAINT "X402MainnetIntent_evidence" CHECK ("status" NOT IN ('SETTLED','PAID') OR ("proofDigest" IS NOT NULL AND "payer" IS NOT NULL AND "transaction" IS NOT NULL AND "settlementReceipt" IS NOT NULL)),
 CONSTRAINT "X402MainnetIntent_quote" CHECK ("quoteObservedAt" < "quoteExpiresAt" AND "expiresAt" <= "quoteExpiresAt")
);
CREATE UNIQUE INDEX "X402MainnetIntent_bookingId_key" ON "X402MainnetIntent"("bookingId");
CREATE UNIQUE INDEX "X402MainnetIntent_nonce_key" ON "X402MainnetIntent"("nonce");
CREATE UNIQUE INDEX "X402MainnetIntent_termsDigest_key" ON "X402MainnetIntent"("termsDigest");
CREATE UNIQUE INDEX "X402MainnetIntent_proofDigest_key" ON "X402MainnetIntent"("proofDigest");
CREATE UNIQUE INDEX "X402MainnetIntent_transaction_key" ON "X402MainnetIntent"("transaction");
CREATE INDEX "X402MainnetIntent_status_updatedAt_idx" ON "X402MainnetIntent"("status","updatedAt");
CREATE INDEX "X402MainnetIntent_userId_createdAt_idx" ON "X402MainnetIntent"("userId","createdAt");

CREATE TABLE "X402MainnetEvent" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "intentId" TEXT NOT NULL,
 "eventKey" TEXT NOT NULL,
 "fromState" TEXT,
 "toState" TEXT NOT NULL,
 "actor" TEXT NOT NULL,
 "evidence" JSONB,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "X402MainnetEvent_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "X402MainnetIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "X402MainnetEvent_eventKey_key" ON "X402MainnetEvent"("eventKey");
CREATE INDEX "X402MainnetEvent_intentId_createdAt_idx" ON "X402MainnetEvent"("intentId","createdAt");

ALTER TABLE "X402MainnetIntent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "X402MainnetEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "X402MainnetIntent", "X402MainnetEvent" FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON TABLE "X402MainnetIntent", "X402MainnetEvent" FROM anon; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON TABLE "X402MainnetIntent", "X402MainnetEvent" FROM authenticated; END IF;
END $$;

-- Even privileged service writers cannot erase the append-only audit.
CREATE FUNCTION "nowww_x402_mainnet_event_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'mainnet payment audit events are append-only'; END $$;
CREATE TRIGGER "X402MainnetEvent_immutable" BEFORE UPDATE OR DELETE ON "X402MainnetEvent"
 FOR EACH ROW EXECUTE FUNCTION "nowww_x402_mainnet_event_immutable"();
