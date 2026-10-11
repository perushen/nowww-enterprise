# Isolated Preview setup — 11 October 2026

Verdict: NO-GO. This configures a protected technical rehearsal, not a live pilot or a TRL certification.

## Completed by engineering

Correct Vercel project: nowww-enterprise / prj_T61z7R4Cknn3v7conSB8jUG0m4A1, team om3gaholdings-projects. Detailed project, deployment, verified nowww.co.za domain and environment metadata access now succeed.

Twelve variables were created and their metadata independently read back. Every one targets only Preview and branch codex/noah-constraints-2-2. Production values were not copied, decrypted or modified.

| Variable | Setting |
| --- | --- |
| PAYMENT_PROVIDER | paystack |
| PAYSTACK_LIVE_ENABLED | false |
| PAYSTACK_TRANSFERS_ENABLED | false |
| NOWWW_PILOT_MERCHANT_SCOPE | freshstop-foodlovers |
| ENTERPRISE_DEMO | false |
| NOWWW_ALLOW_EXTERNAL_AI | false |
| NEXT_PUBLIC_SUPABASE_URL | https://zrjnxfwehbitqwzerwli.supabase.co |
| NEXT_PUBLIC_APP_URL | https://nowww-enterprise-git-codex-noah-c-49b99d-om3gaholdings-projects.vercel.app |
| NOWWW_STAGING_SUPABASE_PROJECT_REF | zrjnxfwehbitqwzerwli |
| NOWWW_STAGING_DB_CA_CERT | Freshly verified official public Supabase provider CA |
| NOAH_QUOTE_SECRET | New separate server-only sensitive value; never publish |
| CRON_SECRET | New separate server-only sensitive value; no worker invoked |

The official CA download matched reviewed PEM SHA-256 700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7, CA fingerprint 80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA, validity 2021-04-28 through 2031-04-26 and self-signature. Trust source: https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt and prior independently reviewed official Studio source in docs/evidence/20261010-staging-tls.md. This is trust configuration, not database authentication evidence.

## Minimum private inputs to unblock database and sign-in

Use the separate project nowww-staging (zrjnxfwehbitqwzerwli), not the production nowww project. Its original current PostgreSQL password is required; it cannot be recovered from saved GitHub secrets. Never paste passwords or private keys into chat.

| Exact destination | Name / input | Required value | How success is verified |
| --- | --- | --- | --- |
| https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit → staging → Environment secrets | MIGRATION_DB_PASSWORD | Original current PostgreSQL password for nowww-staging, unchanged and unencoded | One read-only staging/status job accepts authentication and reports actual history/pending migrations |
| https://vercel.com/om3gaholdings-projects/nowww-enterprise/settings/environment-variables → Add → Preview only → branch codex/noah-constraints-2-2 | NOWWW_STAGING_DB_PASSWORD | The same original staging database password, saved as Sensitive | Candidate health reports db=up after reviewed staging schema is applied; a stored value alone proves nothing |
| Same branch-scoped Vercel location | NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Publishable key from https://supabase.com/dashboard/project/zrjnxfwehbitqwzerwli → Settings → API Keys (or Connect); begins sb_publishable_ | A controlled new and existing test account completes email sign-in into this staging project |
| Same staging Supabase dashboard → Authentication → URL Configuration | Site URL; redirect allow-list | Stable Preview origin above; exact callback https://nowww-enterprise-git-codex-noah-c-49b99d-om3gaholdings-projects.vercel.app/auth/callback | Delivered link establishes a session at the intended preview, never production |

No manual password encoding is needed for these two password fields. The application builds a fixed staging URI and encodes the original value once. Literal percent sequences, whitespace and Unicode are preserved. This path is ignored in production. Invalid supplied raw input never falls back to a different credential. Existing full DATABASE_URL remains supported for Preview if it matches the independently reviewed staging identity and TLS requirements.

Use a publishable public key, never a service-role/secret key in NEXT_PUBLIC_ values. Authentication email delivery remains separate from DNS verification: configure approved staging SMTP under Authentication → Emails → SMTP Settings if necessary, using https://supabase.com/docs/guides/auth/auth-smtp. No test/customer emails were sent by this package.

If the original staging password is unknown, the account owner must manage any staging-only password reset in Supabase; the agent has not reset it or authorised a production credential change.

## Next engineering sequence after inputs are saved

1. At https://github.com/perushen/nowww-enterprise/actions/workflows/migrate.yml, run the reviewed candidate branch, target staging, mode status, confirmation blank. The last observed hosted password was rejected; no unchanged retry was performed here.
2. Inspect actual accepted authentication/history. Only after a reviewed status, authorise isolated staging migration apply; then require post-apply history/schema agreement and separately reviewed Supabase policies/grants. Never use reset, db push, repair or a production target.
3. Redeploy the exact CI-passing candidate Preview with its own settings. Check platform deployment SHA and /api/health.deployment.buildSha agree; db/auth must be usable. A READY build or CONFIG_CLEAN_UNVERIFIED response does not establish end-to-end readiness.
4. Use approved FreshStop and Food Lover's branch catalogue/provenance/stock/pickup data. Existing illustrative products are not verified inventory; no merchant has been activated by these changes.
5. Leave Paystack account verification pending. After the required account access exists, privately configure the approved test key and test webhook for Preview. Require provider-confirmed sandbox payment, signed matching receipt, idempotency and reconciliation; no alternate provider or live charge is enabled.
6. Rehearse merchant acceptance/preparation, authorised driver assignment/collection/delivery/proof, customer/admin updates, refunds and failure recovery using the same durable order. Configure a sandbox worker only after scope review, and observe real heartbeats. No scheduler was activated here.
7. Complete security/performance/accessibility, restore/rollback, trained staff/support and independent evidence review. A narrower first-merchant scope needs explicit approval and declared exclusions; it does not certify both target merchants or the complete signature experience.
8. Founder approves the concrete tested release and live operating/financial scope before production promotion or any real-world transactions. TRL 7 DEMONSTRATED requires actual authorised merchant/customer/payment/delivery evidence from the pilot.

Relevant code: lib/staging-isolation.ts, lib/staging-database.ts, lib/prisma.ts, lib/supabase/config.ts, lib/supabase/verify.ts, lib/storage/onboarding-bucket.ts, next.config.ts, app/api/health/route.ts.

Provider guidance: https://supabase.com/docs/guides/getting-started/api-keys and https://supabase.com/docs/guides/auth/general-configuration.

No secret values, customer data, charges, notifications, orders, hosted migration or live deployment are part of this evidence.
