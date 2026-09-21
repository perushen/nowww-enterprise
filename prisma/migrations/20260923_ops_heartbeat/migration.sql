-- Proof that a scheduled worker actually ran.
--
-- Additive: one new table, nothing existing is touched.
CREATE TABLE "OpsHeartbeat" (
    "name" TEXT NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL,
    "detail" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpsHeartbeat_pkey" PRIMARY KEY ("name")
);
