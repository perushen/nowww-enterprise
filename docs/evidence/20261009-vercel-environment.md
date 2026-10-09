# Vercel access and environment inspection — 9 October 2026

## Observed state
Authorised signed-in browser access to the private NOWWW Vercel project succeeded. This clears the browser sign-in/read-only project-access blocker; it does not repair the connector's project/team authorization.

- Project: `om3gaholdings-projects/nowww-enterprise`.
- Production deployment `B72LdDRTq5jz6cDPBNp8NLe9C94E`: Ready, serving nowww.co.za, source main `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`.
- Preview deployment `8dxTEXFyqiagx7YJZTkCN3ZtW2ww`: Ready, source `8b8ff71fe04e71a40e1010962ba89091197997f0` on `codex/noah-constraints-2-2`.
- Environment-variable dashboard: 21 listed project variables, all Production scoped.
- Explicit Preview filter: **No Environment Variables Added**.
- Explicit Pre-production filter: **No Environment Variables Added**.
- Shared tab: **No shared variables linked**.

No values were revealed or copied. No settings, migration, promotion, financial transaction or customer message was performed. Ready is build status, not runtime commerce evidence.

## Source/configuration mismatch
Inspected exact preview-source files `lib/prisma.ts`, `lib/env.ts`, `lib/supabase/config.ts` and `next.config.ts`:
- Prisma requires `DATABASE_URL`; listed Production names `POSTGRES_URL`, `POSTGRES_PRISMA_URL` and `POSTGRES_URL_NON_POOLING` are not aliases in this source.
- Browser auth requires `NEXT_PUBLIC_SUPABASE_URL` and either `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`; unprefixed listed names are not aliases in this source.
- `NOAH_QUOTE_SECRET` is not listed.
This is a configuration gap against the inspected source, not a measured production outage. Existing immutable deployment overrides and actual database topology were not verified.

## Runtime-access boundary
One browser navigation to the immutable preview's `/api/health` returned `net::ERR_BLOCKED_BY_CLIENT`. This is a browser/client block, not a site-down or bot-detection finding.
A supported Vercel protected-fetch attempt returned 403 at `read_protection_bypass`: the connector lacks authorization for this project's deployment/team. No protection was disabled. No successful preview health response was observed.

## Minimum safe remediation
In [project environment settings](https://vercel.com/om3gaholdings-projects/nowww-enterprise/settings/environment-variables), configure narrowly scoped Preview variables for the candidate branch using an **isolated non-production** database/auth project and Paystack **test** account. Do not copy production database/live provider credentials into Preview.

| Variable | Required value/source |
| --- | --- |
| DATABASE_URL | Actual connection string for the isolated staging PostgreSQL target; stored as Secret |
| NEXT_PUBLIC_SUPABASE_URL | Public URL of the approved staging Supabase auth project |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY | Its public client key; never a service-role/secret key |
| NEXT_PUBLIC_APP_URL | Approved stable staging origin; matching auth callbacks and payment-return origin |
| NOAH_QUOTE_SECRET | Independently generated random secret of at least 32 characters, scoped to staging |
| PAYMENT_PROVIDER | paystack |
| PAYSTACK_SECRET_KEY | Actual authorised test secret; stored as Secret |
| PAYSTACK_LIVE_ENABLED | false |
| PAYSTACK_TRANSFERS_ENABLED | false |
| CRON_SECRET | Separate staging-only worker authentication secret |
| ADMIN_EMAILS | Approved staging operator allowlist; keep admin authentication enabled |

Optional map/model/WhatsApp/push configuration must match the rehearsed scope; disabling live payments does not by itself prevent outbound messaging or refunds through other integrations. Keep live WhatsApp/customer queues and production data out of staging. Model/research/voice parity remains unverified.

After secure setup: inspect target/schema/backup, apply reviewed migrations only to the authorised isolated target, build a new preview (environment changes do not change an existing immutable deployment), confirm authenticated read-only health/schema, then execute the actual sandbox and distinct-role rehearsal. Never run demo/reset/fixture commands against production. Full release verdict remains **NO-GO**; all operational/provider/security/physical fulfilment gates still apply.
