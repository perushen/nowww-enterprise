-- The Prisma owner handles reviews and inventory. No direct API policies.
ALTER TABLE public."PilotStock" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."PilotReview" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."PilotStock", public."PilotReview" FROM PUBLIC;

-- Supabase can grant API roles privileges directly. Plain PostgreSQL and
-- Neon need not have these roles. Remove grants only where they exist.
DO $$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format('REVOKE ALL ON public."PilotStock", public."PilotReview" FROM %I', api_role);
  END LOOP;
END $$;
