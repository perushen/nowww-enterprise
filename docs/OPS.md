# nowww operations runbook

For the current Paystack pilot use `docs/PILOT.md`, `docs/PAYSTACK_SETUP.md`
and `docs/OWNER_TODO.md`. Noah WhatsApp activation and recovery are in
`docs/WHATSAPP_SETUP.md`. Stripe instructions below cover legacy transactions.

## Read-only production preflight

`SMOKE_BASE_URL=https://nowww.co.za npm run pilot:preflight` reads health only.
Set `NOWWW_PILOT_LIVE_PAYMENTS=true` for a live-payment canary, and
`NOWWW_PILOT_WHATSAPP=true` when that channel is part of the pilot.
The response must be a direct HTTP 200 JSON receipt from the requested health URL,
identify NOWWW Enterprise, and explicitly report both database health and
CONFIG_CLEAN_UNVERIFIED with no blocking configuration. Pending, partial,
redirected, wrong-service or contradictory receipts do not pass.
It creates no accounts or orders. Passing automated checks still requires
merchant approval, device UAT, provider-mode checks, staffing and rollback.
The separate `pilot:ready` script writes fixtures and is for isolated rehearsal.

The source-configured GitHub scheduler now requests **operations and push every
five minutes**, using its existing bindings. This choice was authorised on
12 October while external-scheduler account access was unavailable. Private
Actions runners consume minutes (roughly 8,600/month at one billed minute/run);
watch the account allowance and migrate to the external scheduler when access
is restored. GitHub scheduling is best effort and may delay/drop runs: prove
natural heartbeat advances before treating cadence as operational.

Set `NOWWW_GITHUB_SCHEDULER_ENABLED=false`, or disable **Scheduled workers** in
Actions, to stop scheduled executions. Missing bindings fail instead of
reporting success. WhatsApp retains its existing external scheduler; GitHub
does not duplicate its calls. Payment recovery retains its separate gate and
is not enabled by the new recurring operational selection.

Manual GitHub **Scheduled workers** runs now default to `mode=check`: this only
reports whether the existing app/cron bindings are present, validates an HTTPS
origin, and reads public health without sending the cron credential. It does
not invoke workers or prove the credential matches production. `mode=run`
requires an explicit worker choice and defaults to operations plus push;
scheduled runs use that same non-payment selection. A successful
check with `cadence=STALLED_OR_UNVERIFIED` proves local bindings/access, not
operational recovery. No new repository secrets are created by this check.

Observe actual operational cadence after deployment and scheduler activation:

```bash
SMOKE_BASE_URL=https://nowww.co.za node scripts/check-scheduler-heartbeats.mjs
```

This reads only `/api/health` for up to 11 minutes. It requires two successive
heartbeat advances for both operations and push, with recent timestamps; a single
manual run or repeatedly cached health response cannot pass. Observe full payment
recovery separately with `NOWWW_SCHEDULED_WORKERS="recovery push"`; an operational
heartbeat never substitutes for it. Observe the existing external WhatsApp job
with `NOWWW_SCHEDULED_WORKERS="whatsapp"`. It sends no credential and
does not invoke workers. `NOWWW_SCHEDULER_OBSERVE_SECONDS` changes the observation
window (30–3600 seconds); short windows may end before cadence is proven.

For an authorised scheduler runner, `scripts/run-scheduled-workers.sh` accepts
the same worker selection, defaulting to operations plus push. `operations`
targets the separate non-payment endpoint and receipt; `recovery` retains the
full commerce worker that can retry refunds/transfers. Keep the latter
under the existing commerce operator's control while payment approval
is pending. The runner logs worker HTTP status only, keeping upstream error text
and user data out of CI logs. A 207 partial recovery response fails the runner.

**Initial observation, 12 October 2026:** live recovery and push heartbeats were stale while
WhatsApp recovery was fresh. GitHub's optional scheduler runs were skipped;
repository secret/variable inspection was denied to the current integration
(HTTP 403). No external-scheduler API binding or `CRON_SECRET` was available in
this cloud environment. Restoring production cadence requires access to the
existing external scheduler or the subsequently authorised bound GitHub runner,
not new payment credentials. Do not infer completion from these code changes: require
the cadence observation above and successful provider run history.

**Latest deployed verification:** PR #44 is merged as `8bfe6e1`; its separate
operations route and public health fields are live. Binding check
[38361783585](https://github.com/perushen/nowww-enterprise/actions/runs/38361783585)
confirmed the canonical origin, readable health and no boundary whitespace.
The explicitly authorized production-environment run
[38362262432](https://github.com/perushen/nowww-enterprise/actions/runs/38362262432)
returned **401 / `token_mismatch` for both operations and push**. This is a
confirmed credential mismatch, not a successful worker or recurring cadence.

An operator with existing Vercel/GitHub settings access must bind Actions
`NOWWW_CRON_SECRET` to the current production deployment's `CRON_SECRET`, and
retain `NOWWW_APP_URL=https://nowww.co.za`. Use secure settings, never a Git file
or chat. Prefer aligning the scheduler with the existing deployment secret;
rotating the deployment secret would also require updating the existing WhatsApp
scheduler. The present integration cannot read/write those secret settings, and
the selected production Actions job has no Vercel management credential.
The settings paths are **Vercel → om3gaholdings-projects → nowww-enterprise →
Settings → Environment Variables → CRON_SECRET (Production)** and
**GitHub → perushen/nowww-enterprise → Settings → Environments → production →
Environment secrets → NOWWW_CRON_SECRET**. The job uses the `production`
environment; verify any inherited repository secret at **Settings → Secrets
and variables → Actions** instead of creating competing values. Retain the
existing intended deployment and secret owner. If the current value is
non-exportable, account access alone does not authorize silently rotating it.
After repair, run `mode=check`, then explicitly select `mode=run` and
`workers="operations push"`. Require both HTTP 200 results and then at least two
natural scheduled heartbeat advances with zero operations errors. Do not invoke
financial recovery or duplicate WhatsApp as part of this repair.

The later read-only GitHub diagnostic succeeded
([run 38207648492](https://github.com/perushen/nowww-enterprise/actions/runs/38207648492)),
confirming the existing Actions bindings are present and public health is
reachable. A full 11-minute public observation then recorded **zero recovery
and push heartbeat advances**, with zero failed health reads. The deployed
credential match remains unverified; no worker was invoked. Existing credentials
need not be replaced to diagnose the external scheduling problem.

## Local stack

```powershell
# DB
npx prisma dev

# API + web
npm run dev

# Optional: Stripe webhooks
stripe listen --forward-to localhost:3000/api/webhooks/stripe
# copy whsec_… → STRIPE_WEBHOOK_SECRET in .env, restart npm run dev
```

## Stripe (legacy cards)

1. Dashboard → Developers → API keys → set `STRIPE_SECRET_KEY` + `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
2. Webhooks → Add endpoint  
   `https://nowww-enterprise.vercel.app/api/webhooks/stripe`
3. Select events:
   - `checkout.session.completed`
   - `checkout.session.expired`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `payment_intent.payment_failed`
   - `charge.refunded`
4. Copy signing secret → `STRIPE_WEBHOOK_SECRET`

**Idempotency:** `markBookingPaid` no-ops if already `PAID`. Checkout reuses open Stripe sessions.

**Checkout**

```http
POST /api/checkout
{ "bookingId": "...", "provider": "stripe" | "demo" | "auto" }
```

The selected payment provider controls current checkout. The approved pilot
uses Paystack; missing credentials disable real checkout. Test/demo transactions
must never be described as live money, earn rewards or create real payables.

## Supabase Auth + RLS

1. Create project at https://supabase.com  
2. Auth → URL config:  
   - Site URL: `https://YOUR_DOMAIN`  
   - Redirect: `https://YOUR_DOMAIN/api/auth/callback`  
   - Local: `http://localhost:3000/api/auth/callback`
3. Set env:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=
   NEXT_PUBLIC_SUPABASE_ANON_KEY=
   ADMIN_EMAILS=admin@nowww.app
   ADMIN_REQUIRE_AUTH=true
   ```
4. SQL Editor → run **`supabase/APPLY_IN_DASHBOARD.sql`** (every policy file, in
   order, idempotent). Running `001_profiles_rls.sql` alone is not enough: on its
   own it makes every non-admin profile read fail with `infinite recursion`, and
   `002` is the fix. `npm run verify:rls` proves the combined file against a real
   PostgreSQL, including the document-storage policies.
5. **Not optional — promote each operator.** Without this an operator can sign
   into `/admin` and be refused every applicant document, because the two role
   systems are separate: this platform decides who is an operator from
   `ADMIN_EMAILS`, and the storage policies decide from `public.profiles.role`
   via `public.is_admin()`.
   ```sql
   update public.profiles set role = 'ADMIN' where email = 'admin@nowww.app';
   ```
   The operator has to have signed in once for the row to exist. `/admin/approvals`
   checks this on load and shows the exact statement if it is missing; the same
   answer is available at `GET /api/admin/document-access`.

**RLS summary**

| Policy | Effect |
| --- | --- |
| select/update own profile | `auth.uid() = id` |
| cannot self-elevate | role locked to current |
| admin select/update all | `role = 'ADMIN'` |
| upload own document | first path segment = `auth.uid()` |
| read own document | first path segment = `auth.uid()` |
| operator reads / removes any | `public.is_admin()`, i.e. `profiles.role = 'ADMIN'` |

Applicant documents live in the private `onboarding-docs` bucket, at
`<auth.uid()>/<kind>/<uuid>.<ext>`. An applicant may add and read their own and
may **not** overwrite or delete: an uploaded document is evidence, a correction is
a new upload, and the newest is what the queue counts. Operator links are signed
per request and expire after two minutes.

App bookings still use Prisma Postgres; Supabase holds identity (`profiles`). `/api/auth/sync` upserts Prisma `User`.

### Before a real applicant uses it: prove document upload works

`verify:rls` proves the bucket's policies against a real PostgreSQL with a stub
of Supabase Storage. `verify:onboarding` proves the domain composes. **Neither
has ever asked Supabase Storage itself to accept a file.** That path is in the
onboarding critical path, so exercise it once against the real project before a
driver or a store does:

```bash
SMOKE_BASE_URL=https://nowww.co.za NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... SMOKE_APPLICANT_EMAIL=... SMOKE_APPLICANT_PASSWORD=... SMOKE_OPERATOR_EMAIL=... SMOKE_OPERATOR_PASSWORD=... SMOKE_DOCUMENTS_CONFIRM="upload a document to this account" npm run smoke:documents
```

Use a **dedicated applicant account** created for this. It writes one document to
that account: the object is removed at the end when operator credentials are
given, and the `OnboardingDocument` row stays, because no route deletes one —
deliberately, since an uploaded document is evidence.

It fabricates nothing, which is why it does not use `scripts/fixture-target`.
That guard refuses production outright and is right to: it protects scripts that
invent drivers and orders. This one signs in as an account you already own.

The assertion that matters most is the negative one: it tries to upload into
another account's folder and requires storage to **refuse**. That proves
`onboarding_docs_insert_own` is enforced on your project rather than merely
present. If that check fails, one applicant can write into another's folder and
the queue can be tampered with — stop and fix it before anyone onboards.

It also signs an operator link and **fetches it**, comparing the bytes. A signed
URL that comes back and does not serve the file is exactly the failure that would
otherwise be found by an operator trying to check a driving licence.

## Proving the charge path against Paystack

`npm test` proves how we handle shapes we invented, and `verify:lifecycle`
settles through the `demo` provider, which is in-process and deterministic.
Neither has ever asked Paystack anything. This does:

```
PAYSTACK_SECRET_KEY=sk_test_... NEXT_PUBLIC_APP_URL=https://nowww.co.za npm run smoke:payment
```

**Test keys only, and it checks rather than trusting you.** It refuses anything
that does not start with `sk_test_` — a live key would make the transactions it
initialises real. Run it with no key, a live key, or a public key pasted by
mistake and it exits 1 without touching the network.

It sends the exact payload `createPaystackCheckout` builds and asks five
questions the first real customer would otherwise answer: does the account take
this key, does it take ZAR, does the checkout address pass `paystackCheckoutUrl`,
is the amount **the exact number of cents** rather than a hundred times it, and
does an unknown reference raise `PaystackError` without naming our internals.

It never completes a payment — a hosted checkout needs a browser and a card. It
initialises a transaction and abandons it, which is what an unfinished checkout
already looks like to Paystack. It writes nothing here and touches no booking.

### Running it from a phone

You should not paste a secret key into a chat, and the agent working on this
repository is instructed never to hold one. So the key lives in GitHub's secret
store and you trigger the run:

1. **Settings -> Secrets and variables -> Actions -> New repository secret.**
   Name it `PAYSTACK_TEST_SECRET_KEY` and paste the **secret** test key
   (`sk_test_...`) from the Paystack dashboard under Settings -> API Keys.
2. **Actions -> "Smoke test the payment path" -> Run workflow.** Type
   `initialise a test transaction` to confirm.

The secret name is deliberately not `PAYSTACK_SECRET_KEY`, so the workflow
cannot pick up the live credential even if both are installed on the same
repository. It refuses a live key, a public key and anything unrecognised
before reaching the network, and the key is masked in the logs.

The workflow only appears in the Actions tab once the file is on the default
branch.

**A public key (`pk_...`) is not needed anywhere in this project.** Checkout is
a hosted redirect, so the only credential that does anything is the secret key,
server-side. If you are handed a `pk_` key, there is nothing to do with it.

The hundredfold check is the one to watch. ZAR's subunit is cents, so it sends
1234 and requires Paystack to hold 1234. If that ever fails, the provider is
holding R1 234,00 for something priced R12,34, and no test in this repo would
have caught it.

## Admin access matrix

| Config | Behaviour |
| --- | --- |
| No Supabase (local) | Admin open (local demo) |
| Supabase + default | Admin requires login + `ADMIN_EMAILS` |
| `ADMIN_ALLOW_PUBLIC=true` | Open admin on **non-production** only |
| `ENTERPRISE_DEMO=true` | Open admin even on production (sales demos only) |
| `ADMIN_REQUIRE_AUTH=true` | Always require auth for `/admin` + `/api/stats|users|vendors` |
| `VERCEL_ENV=production` | Admin locked by default (ignores `ADMIN_ALLOW_PUBLIC`) |

### Production enterprise checklist

1. Ensure `ENTERPRISE_DEMO` is **unset** (production locks admin automatically)
2. Set `ADMIN_EMAILS` to ops emails (must match Supabase sign-in)
3. Set `STRIPE_WEBHOOK_SECRET` + webhook → `/api/webhooks/stripe`
4. Confirm `/api/health` → `enterprise.ready: true` and `enterprise.gaps: []`
5. Run `supabase/APPLY_IN_DASHBOARD.sql`, then confirm
   `GET /api/admin/document-access` → `ready: true` for every operator. Until it
   does, approvals work but no document opens, and an approval without documents
   needs a recorded reason.

### Bootstrap admin (production)

1. Open https://nowww-enterprise.vercel.app/auth/sign-in?next=/admin  
2. **Sign up** with an email in `ADMIN_EMAILS` (default `admin@nowww.app`)  
3. Confirm email if Supabase requires it, then sign in  
4. `/api/auth/sync` promotes allowlisted emails to Prisma `ADMIN`  
5. You should land on `/admin` with live GMV / users / vendors  

### Stripe webhook (production)

Endpoint (already created for test mode):

`https://nowww-enterprise.vercel.app/api/webhooks/stripe`

Events: `checkout.session.completed`, `checkout.session.expired`,  
`checkout.session.async_payment_*`, `payment_intent.payment_failed`, `charge.refunded`.

Signing secret → Vercel env `STRIPE_WEBHOOK_SECRET` (then redeploy).

**Data isolation:** `GET /api/bookings` returns only the caller's bookings (or all for admin). OTP codes are stripped from list/admin bulk responses; customers see OTP on create + track.

## Mapbox

`NEXT_PUBLIC_MAPBOX_TOKEN=pk.…`  
Token scopes: styles, fonts, geocoding (public token is fine for client maps).

## EAS mobile store builds

```powershell
cd mobile
npm i -g eas-cli
eas login
eas init   # sets projectId in app.config / extra.eas
```

### Android (Play)

```powershell
eas build -p android --profile preview     # APK internal
eas build -p android --profile production  # AAB
eas submit -p android --profile production
```

### iOS (App Store) — requires macOS + Apple Developer

```powershell
eas build -p ios --profile production
eas submit -p ios --profile production
```

Set production API:

```env
EXPO_PUBLIC_API_URL=https://api.nowww.co.za
```

Update `eas.json` → `submit.production.ios` with real Apple IDs.

## Health

```
GET /api/health
```

Returns DB up/down + integration flags (ai, supabase, stripe, mapbox).

## Deploy checklist

- [ ] `DATABASE_URL` production Postgres  
- [ ] `npm run build` green  
- [ ] `XAI_API_KEY`  
- [ ] Mapbox `pk.` token  
- [ ] Stripe keys + webhook  
- [ ] Supabase + RLS migration  
- [ ] `NEXT_PUBLIC_APP_URL`  
- [ ] `ADMIN_EMAILS` + `ADMIN_REQUIRE_AUTH=true`  
- [ ] Mobile `EXPO_PUBLIC_API_URL` + EAS projectId  
