BEGIN;

-- Historical operator decisions survive profile updates/deletion. No document
-- paths or content are stored. Existing snapshots are not invented history.
CREATE TABLE "ActorApprovalDecision" (
    "id" TEXT NOT NULL,
    "actor" TEXT NOT NULL CHECK ("actor" IN ('MERCHANT', 'DRIVER')),
    "actorId" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "action" TEXT NOT NULL CHECK ("action" IN ('review', 'approve', 'reject', 'suspend', 'reinstate')),
    "previousStatus" "ApprovalStatus" NOT NULL,
    "nextStatus" "ApprovalStatus" NOT NULL,
    "note" TEXT,
    "evidence" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ActorApprovalDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ActorApprovalDecision_actor_actorId_createdAt_id_idx"
    ON "ActorApprovalDecision"("actor", "actorId", "createdAt", "id");

-- No client-facing policies: even inherited anon/authenticated grants must not
-- expose operator notes. The trusted server connector must be the table owner
-- or have an explicitly reviewed server-only database policy.
ALTER TABLE "ActorApprovalDecision" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ActorApprovalDecision" FROM PUBLIC;
DO $$
DECLARE client_role TEXT;
BEGIN
    FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
            EXECUTE format('REVOKE ALL ON "ActorApprovalDecision" FROM %I', client_role);
        END IF;
    END LOOP;
END;
$$;

CREATE FUNCTION "deny_actor_approval_history_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Actor approval history is append-only' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER "ActorApprovalDecision_append_only"
    BEFORE UPDATE OR DELETE OR TRUNCATE ON "ActorApprovalDecision"
    FOR EACH STATEMENT EXECUTE FUNCTION "deny_actor_approval_history_mutation"();

COMMIT;
