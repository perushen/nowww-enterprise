# Continue development

Start with the current [system audit](NOWWW_SYSTEM_AUDIT.md), [gap register](NOWWW_GAP_REGISTER.md),
[implementation ledger](NOWWW_IMPLEMENTATION_LEDGER.md) and [test report](NOWWW_TEST_REPORT.md).
They distinguish exact-commit engineering checks from deployed integrations and actual operational evidence.
The [architecture](NOWWW_ARCHITECTURE.md), [release runbook](NOWWW_RELEASE_RUNBOOK.md) and
[founder actions](NOWWW_FOUNDER_ACTIONS.md) describe the safe next steps.

`https://nowww.co.za/api/health` reports current configuration, receipts and worker observations;
it cannot certify a complete customer journey, staffing, security or a TRL. The current review verdict is
**NO-GO — BLOCKERS REMAIN**. See the separate [TRL 6 evidence](NOWWW_TRL6_EVIDENCE.md),
[TRL 7 pilot plan](NOWWW_TRL7_PILOT_PLAN.md) and [TRL 7 evidence register](NOWWW_TRL7_EVIDENCE_REGISTER.md).
Historical [handover](docs/HANDOVER_MASTER_PROMPT.md) and [pilot](docs/PILOT.md) documents remain context;
their dated measurements and older setup descriptions are not current release proof.

# nowww enterprise

Production-grade super-app platform for South Africa: **web + Expo mobile**, AI (Vertex AI), maps (Mapbox), payments (Paystack / Stripe), auth (Supabase), and ops admin.

> Anything. Anytime. Anywhere. — product language aligned with [nowww.co.za](https://www.nowww.co.za).

## Stack

| Layer | Tech |
| --- | --- |
| Web | Next.js 16 App Router, Tailwind v4, Zustand |
| AI | Google Vertex AI (Gemini) via Workload Identity Federation |
| DB | PostgreSQL + Prisma 7 (`@prisma/adapter-pg`) |
| Auth | Supabase Auth (`@supabase/ssr`); explicit local-only demo test identities |
| Pay | Paystack for the pilot (`PAYMENT_PROVIDER=paystack`); legacy Stripe paths and verified provider receipts |
| Maps | Mapbox GL JS + Geocoding |
| Mobile | Expo Router (iOS / Android) |

## Quick start — isolated local development

Use Node 22 and copy `.env.example` to an ignored local `.env`. Never use a production database
for seeds, integration tests or fixture rehearsals. For the repository's disposable PostgreSQL helper
(on a host with PostgreSQL server binaries):

```bash
npm ci
npm run db:local
# Set DATABASE_URL to the local URL printed by the helper, then:
npx prisma migrate deploy
npx prisma generate
npm run dev
```

Alternatively `npm run db:up` starts the PostgreSQL container in `docker-compose.yml` on localhost:5432;
use its local `nowww` database credentials only. Apply committed migrations to that isolated database,
not `db push` or legacy patch scripts. Seed data is optional and synthetic: the guarded seed requires
`ALLOW_MOCK_DATA=true` and an explicitly disposable local target. It is not a merchant agreement or live inventory.
Open http://localhost:3000. Real sign-in requires configured Supabase; a missing integration never
implicitly enables demo identity or successful payment in hosted environments.

### Build

```bash
npm run build
npm start
```

Build generates Prisma and compiles Next.js. It does **not** apply migrations, connect to every external
service or validate a commercial pilot. Production migrations and release approval are separate steps
in [NOWWW_RELEASE_RUNBOOK.md](NOWWW_RELEASE_RUNBOOK.md).

## Environment

`.env.example` lists the names read by the application. A local baseline uses:

```env
DATABASE_URL=postgresql://nowww:nowww@localhost:5432/nowww
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
PAYMENT_PROVIDER=paystack
PAYSTACK_SECRET_KEY=
PAYSTACK_LIVE_ENABLED=false
PAYSTACK_TRANSFERS_ENABLED=false
NOAH_QUOTE_SECRET=
CRON_SECRET=
GOOGLE_CLOUD_PROJECT=
NEXT_PUBLIC_MAPBOX_TOKEN=
```

Supabase also accepts `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in place of the anon key.
Server-only secrets include database, quote, cron and provider credentials; never put them in a
`NEXT_PUBLIC_` variable or commit real values. Paystack test/live mode is derived from the secret prefix;
live checkout additionally requires explicit `PAYSTACK_LIVE_ENABLED=true`. Automated transfers have a
separate opt-in flag and external approval; neither flag is approval to move money.

Vertex uses Google credentials, not an XAI key. Locally it supports Application Default Credentials;
Vercel supports OIDC federation with `GOOGLE_WORKLOAD_IDENTITY_AUDIENCE` and
`GOOGLE_IMPERSONATE_SERVICE_ACCOUNT`. The source also supports a server-only inline service-account
fallback. `NOWWW_ALLOW_EXTERNAL_AI=true` is an explicit third-party processing gate, not per-customer
consent or proof that Vertex is working. Deterministic recipe/catalogue tools remain available without
the model; approved Google web research and voice are separate unfinished capabilities.

| Missing configuration | Actual boundary |
| --- | --- |
| Database | Database-dependent requests fail; a successful build is insufficient |
| Supabase | Real sign-in is unavailable; auth failure does not fall back to demo |
| Selected payment provider | Checkout is unavailable; no hosted demo `PAID` fallback |
| Quote secret | Authenticated signed commerce quotations cannot be trusted/enabled without it |
| Mapbox | UI may use plain address/map fallbacks; verified routing/eligibility still needs its integration |
| Vertex/approved external AI | Local catalogue/recipe fallback; external suggestions may refuse or fail gracefully |
| Cron/channel configuration | Queued work and notifications are not proven delivered or recovered |

Demo identity/payment paths require all three conditions: `ENTERPRISE_DEMO=true`,
`NODE_ENV=development` or `test`, and no `VERCEL_ENV`. Production and Vercel previews fail closed.
Use isolated staging credentials, database and provider test mode for hosted rehearsal.

## Product routes

| Route | Purpose |
| --- | --- |
| `/` | AI-first home (prompt + intents) |
| `/feed` | Grocery / meal catalog + cart |
| `/ride` | Mapbox map, geocoding, book + pay |
| `/offers` | Promotions |
| `/orders` | Live bookings, pay, track |
| `/order` | Universal multi-service booker |
| `/track/[id]` | Live tracking map for a booking |
| `/auth/sign-in` | Supabase sign-in; explicit local-only demo test mode |
| `/join` | Portal hub → customer / General / merchant onboarding |
| `/onboard/*` | Multi-step Careem/onboarding flows |
| `/customer` · `/driver` · `/merchant` | Role portals (jobs, catalogue, OTP complete) |
| `/checkout/success` | Authoritative provider return/pending/refunded status; redirect alone is not payment proof |
| `/admin` | Live ops dashboard |

## API surface

| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/ai/recommend` | Authenticated, rate-limited Vertex suggestions behind external-processing approval |
| GET | `/api/bookings` | Owned bookings or authorised explicit admin scope; direct POST creation returns 405 |
| POST | `/api/agent/quote` · `/api/agent/confirm` | Server-priced signed catalogue quote and explicit customer confirmation |
| GET/PUT | `/api/agent/cart` | Authenticated owned versioned cart |
| GET/PATCH | `/api/bookings/[id]` | Booking detail / status |
| POST | `/api/bookings/[id]/otp` | Authorised handover-code renewal; completion verification uses lifecycle actions |
| GET/PATCH | `/api/notifications` | In-app alerts (job, order, lifecycle) |
| POST | `/api/checkout` | Selected provider hosted checkout for an owned validated order |
| GET | `/api/checkout/confirm` | Authenticated Stripe verification |
| GET | `/api/checkout/paystack/confirm` | Authenticated owned Paystack provider verification |
| POST | `/api/webhooks/paystack` | Signed event verification, matched provider transaction and durable idempotent processing |
| POST | `/api/webhooks/stripe` | Stripe events |
| GET | `/api/drivers/live` | Live driver pins |
| GET | `/api/stats` | Admin dashboard metrics |
| GET | `/api/users` | Admin users |
| GET | `/api/vendors` | Admin vendors |
| GET | `/api/health` | Liveness + integrations |
| GET | `/api/auth/callback` | Supabase OAuth |
| POST | `/api/auth/sync` | Supabase → Prisma user |

## Domain model (Prisma)

`User` · `Vendor` · `Product` · `Order` · `Driver` · `Booking`

Commerce authority also includes `CommerceCart`, `OrderLine`, `InventoryHold`, `BookingEvent`,
`PaystackAttempt`, `PaymentEvent`, `LedgerEntry`, dispatch and durable notification records.
Payment, merchant preparation and delivery are distinct states. See [architecture](NOWWW_ARCHITECTURE.md)
for actual boundaries, cent-based transaction snapshots and remaining operational gaps.

## Mobile

```powershell
cd mobile
npm start
# a = Android · i = iOS · Expo Go for devices
```

Set API base for physical devices:

```powershell
$env:EXPO_PUBLIC_API_URL="http://YOUR_LAN_IP:3000"
```

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate` | Prisma client |
| `npm run db:seed` | Guarded synthetic local seed; never operational merchant data |
| `npm run db:patch` | Legacy repair utility; not the production migration/release procedure |
| `npm run smoke` | API smoke tests |
| `npm run smoke:notify` | OTP + notification fanout E2E |
| `npm test` | The isolated suite. No database, no secrets, no network |
| `npm run verify:db` | The same domain against a **real** PostgreSQL database |
| `npm run db:local` | A throwaway PostgreSQL, no Docker required |
| `npm run verify:all` | Every database-backed check, against that database |
| `npm run smoke:documents` | Document upload against the **real** bucket (see docs/OPS.md) |
| `npm run ci` | Local web/mobile typecheck, lint, unit and build; PostgreSQL CI job is separate |
| `npm run pilot:preflight` | Read-only runtime checks; passing still requires operational UAT |
| `npm run demo:acceptance` | Reviewed private evidence manifest checks; never TRL/release certification |
| `npm run mobile` | Expo |

## Architecture notes

- **Server-only secrets** stay on the server (`PAYSTACK_SECRET_KEY`, `NOAH_QUOTE_SECRET`, `CRON_SECRET` and database credentials).
- **Prisma 7** uses the `pg` driver adapter (`lib/prisma.ts`), connecting on first use.
- **Shared commerce services** implement owned carts, signed quotes, immutable lines, inventory holds and audited lifecycle changes.
- **Provider receipts**, not redirects or client claims, establish authoritative payment state; retries repair ledger work.
- **Admin** reads live SQL metrics through authorised routes; operational staffing and independent review remain separate gates.

## Ops docs

See **[docs/OPS.md](./docs/OPS.md)** for:

- Stripe production webhooks  
- Supabase RLS (`supabase/migrations/001_profiles_rls.sql`)  
- Admin auth matrix  
- EAS Android / iOS store builds  

```powershell
# Store builds (after eas login + eas init in mobile/)
npm run mobile:build:preview
npm run mobile:build:android
```

## Verify everything

```powershell
npm run ci          # typecheck (web + mobile), lint, the whole suite, build
npm run env:check
npm run dev
# another terminal:
npm run smoke
```

`npm test` is deliberately hermetic: the database, the payment provider and the
push service are all test seams, so the suite runs on a phone-driven cloud agent
with no secrets at all. That proves the logic is coherent and **cannot** prove it
survives PostgreSQL, where the unique indexes and transaction isolation the domain
relies on actually live. For that:

```bash
npm run verify:all
```

That starts a throwaway PostgreSQL and runs the whole database-backed set in the
same order CI does: `migrate deploy`, the schema-and-migrations agreement check,
`test:integration`, `verify:db`, `verify:onboarding`, `verify:lifecycle`, `verify:ratelimit` and
`verify:rls`. Each one creates fabricated accounts and orders and removes them
afterwards, including after a failure, and refuses any destination that is not
local.

It does **not** need Docker. The helper requires installed PostgreSQL server binaries; `scripts/local-postgres.sh` starts a cluster from them
on port 5433, where it cannot collide with a docker-compose Postgres on 5432.
`npm run db:local` starts it and prints what to export if you would rather run
the checks one at a time; `npm run db:local:stop` stops it;
`scripts/local-postgres.sh reset` drops and recreates the databases.

For a database you supply yourself, point `DATABASE_URL` at it instead:

```bash
export DATABASE_URL="postgresql://nowww:nowww@127.0.0.1:5432/scratch"
npx prisma migrate deploy
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script   # expect an empty migration
ALLOW_MOCK_DATA=true npm run verify:db
```

Milestone board (live): http://localhost:3000/admin/milestones  
Checklist: [docs/MILESTONES.md](./docs/MILESTONES.md)

## Deployment and current status

Use [the release runbook](NOWWW_RELEASE_RUNBOOK.md) and [founder actions](NOWWW_FOUNDER_ACTIONS.md).
Review the exact candidate SHA and complete CI, stage isolated database/provider credentials, rehearse
append-only migrations/backup/rollback, then run the authenticated customer → merchant → General delivery
and financial reconciliation journey. Configure the correct `nowww-enterprise` Vercel project and redeploy
after environment changes. Builds never apply production migrations automatically.

Production release, actual merchant onboarding, live charges/transfers and material visual changes retain
the founder approval gates. Do not run fixtures, `prisma db push`, reset or demo seeds on production.
The review candidate is not a certified production solution merely because its build/tests pass.
Read [NOWWW_GAP_REGISTER.md](NOWWW_GAP_REGISTER.md), [NOWWW_PAYMENT_VALIDATION.md](NOWWW_PAYMENT_VALIDATION.md),
[NOWWW_SECURITY_REPORT.md](NOWWW_SECURITY_REPORT.md), [NOWWW_NOAH_EVALUATION.md](NOWWW_NOAH_EVALUATION.md)
and [NOWWW_PILOT_OPERATIONS.md](NOWWW_PILOT_OPERATIONS.md) for actual blockers and evidence requirements.
