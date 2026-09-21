-- Documents an applicant actually uploaded.
--
-- Onboarding collected checklists of booleans and nothing else, so the operator
-- approving a driver to carry passengers had no evidence at all. This table is
-- the record of a real file: the file lives in private object storage, and this
-- row lets the approval queue list what was supplied without enumerating a
-- bucket.
--
-- reviewedAt is the step that turns "declared" into "seen". It is the only
-- honest basis on which the word "verified" may ever appear on a screen.
--
-- Additive: no existing table or column is touched.

CREATE TABLE "OnboardingDocument" (
  "id"           TEXT NOT NULL,
  "userId"       TEXT NOT NULL,
  "kind"         TEXT NOT NULL,
  "storagePath"  TEXT NOT NULL,
  "contentType"  TEXT NOT NULL,
  "sizeBytes"    INTEGER NOT NULL,
  "originalName" TEXT,
  "uploadedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt"   TIMESTAMP(3),
  "reviewedById" TEXT,
  CONSTRAINT "OnboardingDocument_pkey" PRIMARY KEY ("id")
);

-- One row per stored object. Registering the same upload twice is a no-op
-- rather than a duplicate the operator has to read past.
CREATE UNIQUE INDEX "OnboardingDocument_storagePath_key" ON "OnboardingDocument"("storagePath");
CREATE INDEX "OnboardingDocument_userId_kind_idx" ON "OnboardingDocument"("userId", "kind");
CREATE INDEX "OnboardingDocument_reviewedAt_idx" ON "OnboardingDocument"("reviewedAt");

ALTER TABLE "OnboardingDocument"
  ADD CONSTRAINT "OnboardingDocument_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
