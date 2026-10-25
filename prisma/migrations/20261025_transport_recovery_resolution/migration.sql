-- Private owner-scoped recovery claims and durable original-reference fences.
-- A customer claim is not proof of an issued quote or a failed booking write.
CREATE TABLE "TransportRecoveryRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL CHECK ("quoteId" ~ '^[a-zA-Z0-9-]{1,100}$'),
  "status" TEXT NOT NULL DEFAULT 'OPEN' CHECK ("status" IN ('OPEN','BOOKED','FENCED')),
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "TransportRecoveryRequest_userId_quoteId_key" ON "TransportRecoveryRequest"("userId", "quoteId");
CREATE UNIQUE INDEX "TransportRecoveryRequest_id_userId_quoteId_key" ON "TransportRecoveryRequest"("id", "userId", "quoteId");
CREATE INDEX "TransportRecoveryRequest_status_requestedAt_id_idx" ON "TransportRecoveryRequest"("status", "requestedAt", "id");
CREATE TABLE "TransportRecoveryDecision" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "requestId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL CHECK (length("actorId") > 0),
  "reason" TEXT NOT NULL CHECK (char_length(btrim("reason")) BETWEEN 10 AND 1000),
  "outcome" TEXT NOT NULL CHECK ("outcome" IN ('BOOKED','FENCED')),
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransportRecoveryDecision_request_owner_fkey" FOREIGN KEY ("requestId", "userId", "quoteId") REFERENCES "TransportRecoveryRequest"("id", "userId", "quoteId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TransportRecoveryDecision_requestId_key" ON "TransportRecoveryDecision"("requestId");
CREATE UNIQUE INDEX "TransportRecoveryDecision_requestId_userId_quoteId_key" ON "TransportRecoveryDecision"("requestId", "userId", "quoteId");
CREATE INDEX "TransportRecoveryDecision_at_idx" ON "TransportRecoveryDecision"("at");
-- Do not let an accidental maintenance write erase the audit or reopen a
-- durably closed original reference. Owners can perform explicitly reviewed
-- maintenance, but ordinary UPDATE/DELETE must preserve these invariants.
CREATE FUNCTION "guard_transport_recovery_decision"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Transport recovery decisions are immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "transport_recovery_decision_immutable"
  BEFORE UPDATE OR DELETE ON "TransportRecoveryDecision"
  FOR EACH ROW EXECUTE FUNCTION "guard_transport_recovery_decision"();
CREATE FUNCTION "guard_transport_recovery_request"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'OPEN' OR EXISTS (SELECT 1 FROM "TransportRecoveryDecision" WHERE "requestId" = OLD."id") THEN
      RAISE EXCEPTION 'Resolved transport recovery references must be retained' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."userId" IS DISTINCT FROM OLD."userId"
    OR NEW."quoteId" IS DISTINCT FROM OLD."quoteId" OR NEW."requestedAt" IS DISTINCT FROM OLD."requestedAt"
    OR (OLD."status" <> 'OPEN' AND NEW."status" IS DISTINCT FROM OLD."status") THEN
    RAISE EXCEPTION 'Transport recovery ownership and resolved state are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "transport_recovery_request_durable"
  BEFORE UPDATE OR DELETE ON "TransportRecoveryRequest"
  FOR EACH ROW EXECUTE FUNCTION "guard_transport_recovery_request"();
ALTER TABLE "TransportRecoveryRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TransportRecoveryDecision" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "TransportRecoveryRequest", "TransportRecoveryDecision" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON TABLE "TransportRecoveryRequest", "TransportRecoveryDecision" FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON TABLE "TransportRecoveryRequest", "TransportRecoveryDecision" FROM authenticated; END IF;
END $$;
