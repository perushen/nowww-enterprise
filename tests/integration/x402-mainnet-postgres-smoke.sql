-- Execute ONLY against a disposable, isolated PostgreSQL database whose
-- NOWWW mainnet migrations have been applied. No production connection.
-- psql -X -v ON_ERROR_STOP=1 -f tests/integration/x402-mainnet-postgres-smoke.sql
BEGIN;
INSERT INTO "User"("id","email","phone","name")
 VALUES ('x402-db-test-user','isolation-x402-test@example.invalid','+27710009999','NOWWW isolated treasury test');
INSERT INTO "Booking"("id","userId","type","total","totalCents")
 VALUES ('x402-db-test-booking','x402-db-test-user','GROCERY',100,10000);
INSERT INTO "X402MainnetIntent"(
  "id","bookingId","userId","asset","receiver","nonce",
  "amountAtomic","amountCents","totalCents","quoteSource",
  "quoteObservedAt","quoteExpiresAt","termsDigest","terms",
  "expiresAt","updatedAt"
) VALUES (
  'x402-db-test-intent','x402-db-test-booking','x402-db-test-user',
  '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  '0x1111111111111111111111111111111111111111',
  '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '5555555',10000,10000,'isolated-only-reference',
  CURRENT_TIMESTAMP,CURRENT_TIMESTAMP + interval '1 minute',
  'x402-isolated-digest', '{}'::jsonb,
  CURRENT_TIMESTAMP + interval '30 seconds', CURRENT_TIMESTAMP
);
INSERT INTO "X402MainnetEvent"("id","intentId","eventKey","toState","actor")
  VALUES ('x402-db-test-event','x402-db-test-intent','x402:test:init','PREPARED','TEST');

DO $assert$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='"X402MainnetIntent"'::regclass)
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='"X402MainnetEvent"'::regclass)
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='"X402MainnetFiatCoverage"'::regclass)
    THEN RAISE EXCEPTION 'private payment tables must have RLS enabled'; END IF;
END
$assert$;

DO $assert$
BEGIN
  BEGIN
    UPDATE "X402MainnetEvent" SET "actor"='TAMPERED' WHERE "id"='x402-db-test-event';
    RAISE EXCEPTION 'append-only event allowed update';
  EXCEPTION WHEN raise_exception THEN
    IF (SELECT "actor" FROM "X402MainnetEvent" WHERE "id"='x402-db-test-event') <> 'TEST'
      THEN RAISE EXCEPTION 'event mutated despite rejection'; END IF;
  END;
END
$assert$;
DO $assert$
BEGIN
  BEGIN
    UPDATE "X402MainnetIntent" SET "status"='SETTLED' WHERE "id"='x402-db-test-intent';
    RAISE EXCEPTION 'unproven payment promoted to SETTLED';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END
$assert$;
DO $assert$
BEGIN
  BEGIN
    UPDATE "X402MainnetIntent" SET "totalCents"=999 WHERE "id"='x402-db-test-intent';
    RAISE EXCEPTION 'incorrect ZAR funding arithmetic was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END
$assert$;
INSERT INTO "X402MainnetFiatCoverage"(
 "id","intentId","coveredCents","fundingReference","evidenceSha256","verifiedBy","source"
) VALUES(
 'x402-db-test-funding','x402-db-test-intent',10000,'x402:isolated-bank-reference',
 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
 'test-operator-A','TREASURY_PREFUND'
);
DO $assert$
BEGIN
  BEGIN
    UPDATE "X402MainnetFiatCoverage"
      SET "approvedBy"='test-operator-A',"approvedAt"=CURRENT_TIMESTAMP
      WHERE "id"='x402-db-test-funding';
    RAISE EXCEPTION 'self-approval accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END
$assert$;
UPDATE "X402MainnetFiatCoverage"
  SET "approvedBy"='test-operator-B',"approvedAt"=CURRENT_TIMESTAMP
  WHERE "id"='x402-db-test-funding';
DO $assert$
BEGIN
  BEGIN
    UPDATE "X402MainnetFiatCoverage"
      SET "coveredCents"=11000
      WHERE "id"='x402-db-test-funding';
    RAISE EXCEPTION 'economic funding evidence changed';
  EXCEPTION WHEN raise_exception THEN
    IF (SELECT "coveredCents" FROM "X402MainnetFiatCoverage" WHERE "id"='x402-db-test-funding') <> 10000
      THEN RAISE EXCEPTION 'coverage mutation survived'; END IF;
  END;
END
$assert$;
UPDATE "X402MainnetFiatCoverage"
  SET "revokedBy"='test-operator-B',"revokedAt"=CURRENT_TIMESTAMP,
      "revocationReason"='Synthetic approval revoked during isolated testing'
  WHERE "id"='x402-db-test-funding';
DO $assert$
BEGIN
  BEGIN
    UPDATE "X402MainnetFiatCoverage"
      SET "revokedAt"=NULL,"revokedBy"=NULL,"revocationReason"=NULL
      WHERE "id"='x402-db-test-funding';
    RAISE EXCEPTION 'revocation could be undone';
  EXCEPTION WHEN raise_exception THEN
    IF (SELECT "revokedAt" FROM "X402MainnetFiatCoverage" WHERE "id"='x402-db-test-funding') IS NULL
      THEN RAISE EXCEPTION 'revocation was reset'; END IF;
  END;
END
$assert$;
SELECT 'PASS: private RLS, append-only events, receipt gate, amount gate, two-person funding, immutable evidence and revocation' AS audit_result;
ROLLBACK;
