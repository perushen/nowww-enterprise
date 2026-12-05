# Continue development

Start with [the handover master prompt](docs/HANDOVER_MASTER_PROMPT.md): the deployed state, the
standing constraints, what is proven versus merely built, and what is blocked on whom.
Then [docs/PILOT.md](docs/PILOT.md) for the operational runbook.

Readiness is not written down anywhere, because a written claim goes stale and reads as
verified. It is derived, at `https://nowww.co.za/api/health`.

# nowww enterprise

Production-grade super-app platform for South Africa: **web + Expo mobile**, AI (Vertex AI), maps (Mapbox), payments (Paystack / Stripe), auth (Supabase), and ops admin.

> Anything. Anytime. Anywhere. — product language aligned with [nowww.co.za](https://www.nowww.co.za).

## Stack

| Layer | Tech |
| --- | --- |
| Web | Next.js 16 App Router, Tailwind v4, Zustand |
| AI | Google Vertex AI (Gemini) via Workload Identity Federation |
| DB | PostgreSQL + Prisma 7 (`@prisma/adapter-pg`) |
| Auth | Supabase Auth (`@supabase/ssr`) + demo local session |
| Pay | Paystack (South Africa, default for ZA) or Stripe Checkout + webhooks |
| Maps | Mapbox GL JS + Geocoding |
| Mobile | Expo Router (iOS / Android) |

## Quick start

```powershell
cd $env:USERPROFILE\nowww-enterprise

# Terminal 1 – local Postgres
npx prisma dev

# Terminal 2
npm install
npx prisma generate
npm run db:patch   # optional: apply payment columns if needed
npm run db:seed
npm run dev
```

Open http://localhost:3000

### Production build

```powershell
npm run build
npm start
```

## Environment

Copy `.env.example` → `.env`:

```env
DATABASE_URL="postgres://postgres:postgres@localhost:51214/template1?sslmode=disable"
NEXT_PUBLIC_APP_URL=http://localhost:3000
XAI_API_KEY=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
STRIPE_SECRET_KEY=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_MAPBOX_TOKEN=pk....
```

| Missing key | Behaviour |
| --- | --- |
| Supabase | Local demo sign-in session |
| Stripe | Demo pay marks booking `PAID` |
| Mapbox | Map placeholder + plain address fields |
| XAI | AI routes return clear 503 |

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
| `/auth/sign-in` | Supabase or demo auth |
| `/join` | Portal hub → customer / General / merchant onboarding |
| `/onboard/*` | Multi-step Careem/onboarding flows |
| `/customer` · `/driver` · `/merchant` | Role portals (jobs, catalogue, OTP complete) |
| `/checkout/success` | Stripe / demo success |
| `/admin` | Live ops dashboard |

## API surface

| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/ai/recommend` | Grok recommendations |
| GET/POST | `/api/bookings` | List / create bookings |
| GET/PATCH | `/api/bookings/[id]` | Booking detail / status |
| POST | `/api/bookings/[id]/otp` | Verify / resend handover OTP |
| GET/PATCH | `/api/notifications` | In-app alerts (job, order, lifecycle) |
| POST | `/api/checkout` | Stripe session or demo pay |
| GET | `/api/checkout/confirm` | Confirm Stripe session |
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

Booking includes `paymentStatus`, Stripe ids, `aiAgentLog`, pickup/dropoff JSON.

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
| `npm run db:seed` | Seed demo data |
| `npm run db:patch` | SQL patch for payment columns |
| `npm run smoke` | API smoke tests |
| `npm run verify:onboarding:browser` | Phone/desktop onboarding correction and retry checks against a local app |
| `npm run verify:storefront:browser` | Both pilot storefronts in light/dark at phone/desktop sizes with isolated catalogue fixtures |
| `npm run verify:pilot:browser` | Merchant, General ride/delivery and rider journeys, including action failures and recovery, in both themes |
| `npm run smoke:notify` | OTP + notification fanout E2E |
| `npm test` | The isolated suite. No database, no secrets, no network |
| `npm run verify:db` | The same domain against a **real** PostgreSQL database |
| `npm run db:local` | A throwaway PostgreSQL, no Docker required |
| `npm run verify:all` | Every database-backed check, against that database |
| `npm run smoke:documents` | Document upload against the **real** bucket (see docs/OPS.md) |
| `npm run ci` | Everything the pull request gate runs |
| `npm run mobile` | Expo |

## Architecture notes

- **Server-only secrets** stay in API routes (`XAI_API_KEY`, `STRIPE_SECRET_KEY`).
- **Prisma 7** uses the `pg` driver adapter (`lib/prisma.ts`).
- **Booking service layer** lives in `lib/bookings.ts` (shared create/list/stats).
- **Graceful degradation** when third parties are unconfigured.
- **Admin** reads live SQL metrics via `/api/stats`.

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
`test:integration`, `verify:db`, `verify:lifecycle`, `verify:ratelimit` and
`verify:rls`. Each one creates fabricated accounts and orders and removes them
afterwards, including after a failure, and refuses any destination that is not
local.

It does **not** need Docker. Most images carrying the Postgres client carry the
server too, so `scripts/local-postgres.sh` starts a cluster from those binaries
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

## Local verification while provider approval is pending

`npm run ci` runs both typechecks, lint, the isolated unit suite and the production build. The unit runner applies the same test-only fixture settings as GitHub CI in its child process; these settings do not carry into the build or application. No payment approval or credentials are needed for these checks.

With local PostgreSQL configured, run `npm run verify:all` for migrations, integration, onboarding, lifecycle, rate-limit and RLS checks. These create labelled fixtures on a local database and remove them afterwards. They exercise the application against PostgreSQL; they do not prove a real provider payment or delivery.

After `npm run build`, start the local app with `npm start`. In another terminal:

```bash
npm run smoke                       # GET-only health, pages, catalogue and API checks
npm run e2e                         # local API boundaries and public surfaces
npm run verify:onboarding:browser    # actual onboarding UI with synthetic registration failures
```

The browser command uses `playwright-core` from the installed `mobile/` dependencies and Chromium. Set `SMOKE_CHROMIUM` or `CHROMIUM_EXECUTABLE_PATH` to an installed Chromium executable, or use Playwright's installed browser. It accepts only loopback servers (`SMOKE_BASE_URL`, default `http://127.0.0.1:3000`) and blocks external browser requests. Customer, merchant and General journeys run at phone and desktop sizes, including correction from review, retained fields, pending submission, duplicate-contact errors and retry. Registration is intercepted; no real accounts, documents or payments are created. Reports and screenshots are written to ignored `coverage/onboarding-browser/`.

Against the same rebuilt server, run `npm run verify:storefront:browser` and `npm run verify:pilot:browser`. These also require the installed mobile dependencies and Chromium, accept loopback only, intercept every API call and block external requests. The storefront suite checks both pilot stores at 390px/1360px in light/dark, search and aisle intersections, sorting, pagination, illustration labels, text contrast, theme persistence and closed ordering for proposals. The pilot suite walks merchant editing/publishing/preparation, General ride and delivery handovers, rider route/tier review and failed checkout retry. It exercises lost updates, retained action errors and a deliberately slow superseded quote. Evidence goes to ignored `coverage/storefront-browser/` and `coverage/pilot-browser/`; providers, physical journeys and real payment are not certified. The dated four-day acceptance checklist is [the 16 October pilot build](docs/PILOT_BUILD_2026-10-16.md).

Provider approval, current-mode signed payment/webhook evidence and an actual merchant/customer fulfilment demonstration remain separate pilot gates. Business-document submission alone does not establish approval.

For an installable internal Android pilot, use the reviewed **Internal Android pilot APK** Actions workflow or `npm run mobile:pilot:android` with the prepared native toolchain. See [internal Android instructions](docs/INTERNAL_ANDROID_PILOT.md) for public bootstrap validation, separate signing/package identity, artifact verification and the device checks still required.

The [build completion record](docs/BUILD_COMPLETION_STATUS.md) links the signed APK, successful actual emulator launch in both themes, release checks and confirmed access/operational gates. Emulator evidence remains separate from a real merchant, handset or paid pilot.

Native ride regressions run with `npm run verify:native:ride:browser`. For the merchant and General screens, start a fresh mobile bundler on port 8082 with `CI=1`, `EXPO_PUBLIC_API_URL=http://127.0.0.1:59999`, `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:59998` and `EXPO_PUBLIC_SUPABASE_ANON_KEY=synthetic-dashboard-public-anon-key`, then run `npm run verify:native:dashboards`. These loopback bindings are synthetic fixtures; do not use them in a handset build. Both harnesses exercise the actual native screen components in light/dark with controlled responses and blocked external requests. Android compilation also runs in CI; an export does not establish a signed APK or handset GPS/push behaviour.

`npm run merchant:preflight` audits the pilot catalogue and existing merchant/operator receipts using GET requests; see [merchant acceptance](docs/MERCHANT_ACCEPTANCE.md) for secure session bindings and physical checks. `npm run scheduler:check` checks existing scheduler bindings and public health without sending its credential or invoking a worker. `npm run verify:scheduler` observes genuine heartbeat advances; see [operations](docs/OPS.md). A recent receipt alone does not prove repeatable scheduling.

## Deploy

**Vercel**

```powershell
npx vercel --prod
# set env vars in Vercel dashboard (DATABASE_URL, XAI, Mapbox, Stripe, Supabase)
```

**Docker Postgres**

```powershell
npm run db:up
# DATABASE_URL=postgresql://nowww:nowww@localhost:5432/nowww
npx prisma db push
npm run db:seed
```

## Status

The storefront and dashboard builds have repeatable local verification. Live readiness still requires verified recurring workers, real merchant/operator acceptance and handset/provider checks. Paystack approval remains pending. Follow the current [pilot acceptance checklist](docs/PILOT_BUILD_2026-10-16.md) and [Android build instructions](docs/MOBILE_BUILD.md); passing compilation or synthetic tests does not establish TRL 7.

