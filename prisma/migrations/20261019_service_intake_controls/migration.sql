CREATE TABLE "ServiceIntakeControl" (
  "scope" TEXT NOT NULL PRIMARY KEY CHECK ("scope" IN ('GLOBAL','RIDE','PARCEL','MERCHANT_DELIVERY','MERCHANT_COLLECTION')),
  "accepting" BOOLEAN NOT NULL DEFAULT true,
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0)
);
CREATE TABLE "ServiceIntakeDecision" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "scope" TEXT NOT NULL,
  "actorId" TEXT NOT NULL CHECK (length("actorId") > 0),
  "reason" TEXT NOT NULL CHECK (length("reason") BETWEEN 10 AND 1000),
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "previousAccepting" BOOLEAN NOT NULL,
  "accepting" BOOLEAN NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ServiceIntakeDecision_scope_fkey" FOREIGN KEY ("scope") REFERENCES "ServiceIntakeControl"("scope") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ServiceIntakeDecision_scope_revision_key" ON "ServiceIntakeDecision"("scope", "revision");
CREATE INDEX "ServiceIntakeDecision_at_idx" ON "ServiceIntakeDecision"("at");

-- Compatibility only. No reviewed decision, actor or approved service is invented.
INSERT INTO "ServiceIntakeControl" ("scope", "accepting", "revision") VALUES
  ('GLOBAL', true, 0), ('RIDE', true, 0), ('PARCEL', true, 0),
  ('MERCHANT_DELIVERY', true, 0), ('MERCHANT_COLLECTION', true, 0);

ALTER TABLE "ServiceIntakeControl" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ServiceIntakeDecision" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "ServiceIntakeControl", "ServiceIntakeDecision" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ServiceIntakeControl", "ServiceIntakeDecision" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ServiceIntakeControl", "ServiceIntakeDecision" FROM authenticated;
  END IF;
END $$;
