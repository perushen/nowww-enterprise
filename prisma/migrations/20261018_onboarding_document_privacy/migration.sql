-- Onboarding documents are private server-managed application records, not a
-- browser-facing table. They include storage object paths and operator review
-- facts. Applicants and operators use the authorized narrow HTTP projections.
-- No browser policy is installed. RLS also denies CRUD should a later default
-- grant accidentally grant a browser role table privileges.
-- Runtime DATABASE_URL must use the table owner or a dedicated BYPASSRLS role;
-- do not weaken this policy for an unprivileged browser/database connection.
ALTER TABLE "OnboardingDocument" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "OnboardingDocument" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "OnboardingDocument" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "OnboardingDocument" FROM authenticated;
  END IF;
END $$;
