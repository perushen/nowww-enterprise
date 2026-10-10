# Hosted staging access and configuration — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** This is dashboard/configuration evidence, not a migration, payment, customer journey or TRL demonstration.

After the founder completed the supported Cloud Browser handoff, Supabase sign-in was positively verified. Organisation `om3gaholdings` lists separate `nowww` and `nowww-staging` projects. The inspected staging project is `zrjnxfwehbitqwzerwli`, Central EU (Frankfurt), healthy. Its overview reports no migrations, no backups and no repository connection; Database → Tables → public reports **0 tables / No tables created yet**. Only the public schema was inspected; this does not claim that internal Supabase schemas are absent. The project's own main branch is labelled PRODUCTION by Supabase; its distinct project identity establishes isolation from the operating `nowww` project.

Connect → ORM → Prisma exposes password placeholders, not a recovered database password. Verified shared pooler host: `aws-1-eu-central-1.pooler.supabase.com`; database `postgres`; user `postgres.zrjnxfwehbitqwzerwli`; migration session port 5432, application transaction port 6543. Auth URL: `https://zrjnxfwehbitqwzerwli.supabase.co`. No secret values are recorded here.

GitHub initially had no `staging` environment. The agent created it, selected restricted deployment branches and saved the exact branch rule `codex/noah-constraints-2-2`. GitHub confirms **1 branch and 0 tags allowed**, currently matching one branch. Three environment variables were saved and visibly verified:

| Name | Value |
| --- | --- |
| MIGRATION_DB_HOST | aws-1-eu-central-1.pooler.supabase.com |
| MIGRATION_DB_NAME | postgres |
| MIGRATION_DB_USER | postgres.zrjnxfwehbitqwzerwli |

Verified configuration page: `https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit`.

**Remaining immediate blocker:** this environment has no secrets. Founder must privately add environment secret `DIRECT_URL` containing the complete staging session URI with the existing database password, percent-encoded where necessary, and TLS `sslmode=require`. Do not enter the password in chat, source, or a plain environment variable. Do not copy a Production credential. If the staging password is unknown, the founder must perform any password reset themselves in Supabase; no password reset was attempted.

Next: read-only migration status on the reviewed candidate branch, inspect the result, then the authorised isolated staging migration and post-apply schema/policy verification. Vercel Preview and test-payment configuration remain separate dependencies. No workflow was dispatched, no hosted SQL applied, no database credential tested, no production setting changed, no provider transaction/customer message/real-business onboarding performed. No successful demo/video or TRL status is asserted. Prior Google-sign-in authorisation blocker is cleared; the current blocker is secure staging credential setup.
