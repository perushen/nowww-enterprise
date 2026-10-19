ALTER TABLE "Vendor"
  ADD COLUMN "acceptingOrders" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "operatingPolicy" JSONB,
  ADD COLUMN "operatingRevision" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Vendor_operating_revision_check" CHECK ("operatingRevision" >= 0);

CREATE TABLE "MerchantOperatingAudit" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "vendorId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL CHECK ("actorRole" IN ('MERCHANT','ADMIN')),
  "reason" TEXT NOT NULL CHECK (length("reason") BETWEEN 10 AND 1000),
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "previous" JSONB NOT NULL,
  "next" JSONB NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MerchantOperatingAudit_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MerchantOperatingAudit_vendorId_revision_key" ON "MerchantOperatingAudit"("vendorId", "revision");
CREATE INDEX "MerchantOperatingAudit_at_idx" ON "MerchantOperatingAudit"("at");
ALTER TABLE "MerchantOperatingAudit" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "MerchantOperatingAudit" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "MerchantOperatingAudit" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "MerchantOperatingAudit" FROM authenticated;
  END IF;
END $$;
