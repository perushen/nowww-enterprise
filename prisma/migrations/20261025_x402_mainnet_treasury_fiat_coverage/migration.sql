-- Additive financial control: USDC receipt does not by itself fund a ZAR payout.
CREATE TABLE "X402MainnetFiatCoverage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "intentId" TEXT NOT NULL,
  "coveredCents" INTEGER NOT NULL CHECK ("coveredCents" >= 100),
  "currency" TEXT NOT NULL DEFAULT 'ZAR' CHECK ("currency" = 'ZAR'),
  "fundingReference" TEXT NOT NULL,
  "evidenceSha256" TEXT NOT NULL CHECK ("evidenceSha256" ~ '^[0-9a-f]{64}$'),
  "verifiedBy" TEXT NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approvedBy" TEXT,
  "approvedAt" TIMESTAMP(3),
  "revokedBy" TEXT,
  "revokedAt" TIMESTAMP(3),
  "revocationReason" TEXT,
  "source" TEXT NOT NULL CHECK ("source" IN ('FIAT_CONVERSION', 'TREASURY_PREFUND')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "X402MainnetFiatCoverage_intentId_fkey"
    FOREIGN KEY ("intentId") REFERENCES "X402MainnetIntent"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "X402MainnetFiatCoverage_two_person_approval"
    CHECK (("approvedBy" IS NULL) = ("approvedAt" IS NULL)
       AND ("approvedBy" IS NULL OR "approvedBy" <> "verifiedBy")),
  CONSTRAINT "X402MainnetFiatCoverage_revocation"
    CHECK (("revokedBy" IS NULL) = ("revokedAt" IS NULL)
       AND ("revokedAt" IS NULL OR "approvedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "X402MainnetFiatCoverage_intentId_key" ON "X402MainnetFiatCoverage"("intentId");
CREATE UNIQUE INDEX "X402MainnetFiatCoverage_fundingReference_key" ON "X402MainnetFiatCoverage"("fundingReference");
CREATE INDEX "X402MainnetFiatCoverage_verifiedBy_verifiedAt_idx" ON "X402MainnetFiatCoverage"("verifiedBy","verifiedAt");
ALTER TABLE "X402MainnetFiatCoverage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "X402MainnetFiatCoverage" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON TABLE "X402MainnetFiatCoverage" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON TABLE "X402MainnetFiatCoverage" FROM authenticated;
  END IF;
END $$;

-- Preserve original evidence. Second approver can approve only once;
-- revocation is one-way and cannot replace/overwrite original approval.
CREATE FUNCTION "nowww_x402_fiat_coverage_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN
   RAISE EXCEPTION 'fiat coverage evidence is not deletable';
 END IF;
 IF NEW."id" <> OLD."id" OR NEW."intentId" <> OLD."intentId"
    OR NEW."coveredCents" <> OLD."coveredCents"
    OR NEW."currency" <> OLD."currency"
    OR NEW."fundingReference" <> OLD."fundingReference"
    OR NEW."evidenceSha256" <> OLD."evidenceSha256"
    OR NEW."verifiedBy" <> OLD."verifiedBy"
    OR NEW."verifiedAt" <> OLD."verifiedAt"
    OR NEW."source" <> OLD."source"
    OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'fiat coverage economic evidence is immutable';
 END IF;
 IF OLD."approvedAt" IS NOT NULL AND
    (NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt" OR
     NEW."approvedBy" IS DISTINCT FROM OLD."approvedBy") THEN
    RAISE EXCEPTION 'fiat coverage approval cannot be changed';
 END IF;
 IF OLD."revokedAt" IS NOT NULL AND
    (NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt" OR
     NEW."revokedBy" IS DISTINCT FROM OLD."revokedBy" OR
     NEW."revocationReason" IS DISTINCT FROM OLD."revocationReason") THEN
    RAISE EXCEPTION 'fiat coverage revocation cannot be changed';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "X402MainnetFiatCoverage_guard" BEFORE UPDATE OR DELETE ON "X402MainnetFiatCoverage"
  FOR EACH ROW EXECUTE FUNCTION "nowww_x402_fiat_coverage_guard"();
