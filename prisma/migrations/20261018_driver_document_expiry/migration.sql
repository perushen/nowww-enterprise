-- Nullable dates preserve existing applications; issuing a signed URL is not verification.
ALTER TABLE "OnboardingDocument"
  ADD COLUMN "declaredExpiryDate" DATE,
  ADD COLUMN "verifiedExpiryDate" DATE,
  ADD COLUMN "expiryDecision" TEXT,
  ADD COLUMN "expiryReviewedAt" TIMESTAMP(3),
  ADD COLUMN "expiryReviewedById" TEXT,
  ADD COLUMN "expiryReviewVersion" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "OnboardingDocument_expiry_decision_check" CHECK ("expiryDecision" IS NULL OR "expiryDecision" IN ('VERIFIED','REJECTED')),
  ADD CONSTRAINT "OnboardingDocument_expiry_review_version_check" CHECK ("expiryReviewVersion" >= 0),
  ADD CONSTRAINT "OnboardingDocument_expiry_verified_date_check" CHECK ("expiryDecision" IS DISTINCT FROM 'VERIFIED' OR ("verifiedExpiryDate" IS NOT NULL AND "expiryReviewedAt" IS NOT NULL));

CREATE TABLE "DocumentExpiryReview" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "documentId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "decision" TEXT NOT NULL CHECK ("decision" IN ('VERIFIED','REJECTED')),
  "previousDate" DATE,
  "nextDate" DATE,
  "reason" TEXT NOT NULL CHECK (length("reason") BETWEEN 10 AND 1000),
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentExpiryReview_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "OnboardingDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DocumentExpiryReview_documentId_version_key" ON "DocumentExpiryReview"("documentId", "version");
CREATE INDEX "DocumentExpiryReview_at_idx" ON "DocumentExpiryReview"("at");
-- Private server-managed audit. No browser role receives a policy.
ALTER TABLE "DocumentExpiryReview" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "DocumentExpiryReview" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "DocumentExpiryReview" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "DocumentExpiryReview" FROM authenticated;
  END IF;
END $$;
