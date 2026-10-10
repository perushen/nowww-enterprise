# Staging authentication retry — 10 October 2026

## Latest hosted retry — 10 October 2026, 15:37 SAST

**BLOCKED: staging PostgreSQL authentication/authorisation.** The founder updated DIRECT_URL in the correct restricted staging GitHub environment at 2026-10-10T13:33:42Z; root inspected only this saved metadata. Read-only staging/status run [38056364976](https://github.com/perushen/nowww-enterprise/actions/runs/38056364976), exact source `7427dfe890791beb4ac505b98863592d84086707`, again rejected authentication/authorisation at 13:37:03Z. No migration history was inspected and no migrations ran. Independent reviewer verified run/head/logs. CI38055918288 passed this candidate. Prior strict-CA/TLS fix remains effective.

Required private correction: use the PostgreSQL database password belonging to separate `nowww-staging` project `zrjnxfwehbitqwzerwli`, URL-encode only the original password component exactly once, and replace the staging DIRECT_URL secret. Preserve verified user `postgres.zrjnxfwehbitqwzerwli`, host `aws-1-eu-central-1.pooler.supabase.com`, session port5432, database postgres and sslmode=require. If the password is unknown, the founder must reset **only nowww-staging** in their own Supabase browser (Database → Settings), update affected staging connections, then save the new URI in GitHub. No password/API key enters chat; agent must not read or reset credentials. Re-run read-only status once after correction.

Independent review inspected all35 exact committed migration files and passed58 focused migration/TLS tests. Isolated staging deploy is conditional on actual fresh=true/0applied/35pending; this condition is not yet met. Before fixtures/application use, inspect actual Supabase Data API grants because most Prisma tables lack RLS. No customer traffic/data or provider operations are authorised by connectivity alone. NO-GO/TRL verdicts remain unchanged. [Retry evidence](docs/evidence/20261010-staging-auth-retry.md).


## Custody and limits

Manual workflow_dispatch, candidate branch codex/noah-constraints-2-2, inputs staging/status/blank confirmation. Run38056364976, validate job114225608090 passed; database job114225634347 failed. Fixed provider category only; no raw provider error, URI, credential value or private customer data logged. Canonical head7427dfe890791beb4ac505b98863592d84086707 and completedfailure13:37:06Z verified by root and independent reviewer. Metadata datetime for GitHub secret13:33:42Z was read from its visible row; secret value was never accessed.

The finite diagnostic combines password authentication and role authorisation errors and therefore cannot establish that the password alone is wrong. No unchanged-secret retry is warranted. Exact hosted schema/DDL rights, migration history, Data API grants and application journey are still unverified. A corrected saved field must be followed by a successful read-only run before isolated migration.

Exact migration audit used repository source blobs (35files/75,262bytes). Local recovered SQL has one extra trailing LF per file and must not be republished or used for authoritative checksums. No SQL/source runtime changes in this evidence work package. No production mutation, live charge, customer message or real-business onboarding.
