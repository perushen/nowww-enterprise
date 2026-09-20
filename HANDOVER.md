> **Latest build: [20 September agentic commerce handover](docs/AGENTIC_COMMERCE_2026-09-20.md).**
> Adds role-scoped chat (web and Expo), a reward credit ledger with referrals and
> redemption, and an allow-listed agent tool contract. 452 isolated tests plus 46
> checks against a real PostgreSQL database; all 20 migrations replay onto a clean
> database with an empty diff. Supersedes the test counts below. Still no real
> payment, no handset and no physical handover.

> Latest payment provider: [Paystack South Africa setup and handover](docs/PAYSTACK_SETUP.md). Owner approved Paystack for OM3GA HOLDINGS (PTY) LTD. Account activation and private credentials are still required; no live payment certification.

> Latest authentication diagnosis and outstanding Supabase settings: [13 September magic-link handover](docs/MAGIC_LINK_FIX_2026-09-13.md). Company SSO removed; live email sign-in is not yet verified end to end.

> Latest payment fixes and South African account activation blocker: [13 September payment handover](docs/PAYMENT_READINESS_2026-09-13.md). Stripe remains in test mode; live payments are not enabled.

> Latest Explore implementation and validation: [13 September Explore handover](docs/EXPLORE_2_IMPLEMENTATION_2026-09-13.md). Supersedes earlier Explore/test-count notes; includes current supply and limits.

> Latest first-merchant pilot handover: [docs/FRESHSTOP_PILOT_HANDOVER.md](docs/FRESHSTOP_PILOT_HANDOVER.md). Includes 9 September onboarding, interim rates and explicit remaining go-live gates.

# NOWWW engineering handover — 8 September 2026

Latest development: [enterprise update](docs/ENTERPRISE_PROGRESS_2026-09-08.md) and [SSO activation](docs/SSO_SETUP.md). These supersede earlier test counts and completed implementation items below.

Prepared for Eyassu (requested GitHub handle: @adapole). Objective: complete and validate merchant delivery, order tracking and e-hailing from customer request through payment, merchant preparation, driver assignment and verified fulfilment.

## Current release

- Repository: https://github.com/perushen/nowww-enterprise (main).
- Application release commit: e89b94a, authored as om3gaholdings <om3gaholdings@gmail.com>.
- Live: https://nowww.co.za and https://www.nowww.co.za; both verified HTTP 200 with current homepage on 8 September.
- Alternate: https://nowww-enterprise.vercel.app.
- Vercel project: nowww-enterprise, team om3gaholdings-projects.
- Deployment: dpl_59KZpHiYtzWav45B4So6g9jD2hcv, READY, production.
- Both Cloudflare A records now point only to 76.76.21.21. Old 185.158.133.1 records removed. A certificate covering both domains was issued successfully.
- Production build and TypeScript passed. Public homepage, feed, ride and delivery returned 200; health reported database up.
- This is a deployed implementation, not a completed or approved pilot. Real fulfilment and financial integrity still require the acceptance checks below.

## Completed changes

- Polished responsive interface, light/dark themes, teal accent, NOWWW N branding for Noah, rotating typewriter suggestions. Home: Anything. Anytime. Anywhere. / You bring the need. Noah brings the solution.
- Verified-session authorization and ownership checks; production demo identities/payments disabled.
- Real database catalogue, server-priced customer-bound signed quotes, explicit confirmation, Stripe checkout integration and idempotent order creation.
- Delivery/collection basket; ride and parcel quote UI backed by Mapbox road routes; merchant ownership and readiness; transactional driver claims; timestamped GPS tracking and handover codes are implemented but need full lifecycle testing.
- Removed five verified mock merchants, four products, five unused merchant fixture accounts and 30 related notifications. No merchant-linked bookings existed. Customer/booking history was preserved. Catalogue is intentionally empty until genuine merchants onboard.
- Removed merchant seed fixtures. seed/e2e/pilot/smoke fixture writers require ALLOW_MOCK_DATA=true and reject NODE_ENV=production. These flags alone do not isolate a database: use a dedicated test DB and test URLs. Never run fixture scripts against production.

## Fresh verification: 8 September 2026

Command: npx --no-install tsx --test tests/agent-commerce.mts tests/collection-flow.mts tests/security-regression.mts

31 tests: 29 passed, 2 failed. Failures in tests/collection-flow.mts:
- unpaid orders cannot be prepared: actual 404, expected 409.
- merchant prepares and marks ready; only owner confirms collection: actual 404, expected 200.

Review fixtures against persisted vendorId, merchantStatus and fulfillment. Preserve tenant authorization when correcting tests. These tests use isolated adapters; they do not prove real provider/device integration. Earlier focused lint had one driver GPS effect dependency warning; repository-wide lint was not rerun for this handover.

## Local setup and deployment

1. Clone the repository and run npm ci.
2. Obtain environment values from the owner through secure service access; do not commit or send live .env files. Use a separate test database and Stripe test credentials.
3. Configure DATABASE_URL, NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, STRIPE_SECRET_KEY, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET, NEXT_PUBLIC_MAPBOX_TOKEN and NOAH_QUOTE_SECRET. ADMIN_EMAILS controls admin admission.
4. NOAH_QUOTE_SECRET is configured as a sensitive production Vercel variable. Generate a distinct random secret of at least 32 characters for test environments.
5. Run npm run dev -- --port 3109, npm run typecheck, the regression command above and npm run build. Do not overwrite .next while a local production server is running.
6. Use reviewed branches/PRs for completion work. GitHub access does not grant Vercel, Neon, Supabase, Stripe, Mapbox or Cloudflare access; ask the owner for the minimum required service roles.
7. Deploy approved revisions to the existing linked Vercel project. Verify both domains, auth redirects, checkout redirects, database health and actual webhook processing. Check that production NEXT_PUBLIC_APP_URL and Supabase redirect allowlists use the intended public domain; their current values were not revalidated for this handover.

XAI_API_KEY may exist, but Noah currently matches catalogue text locally; do not assume working generative-agent calls. Earlier xAI credits were unavailable. Browser driver GPS requires an open foreground page. Live transport is gated by NOWWW_LIVE_TRANSPORT unless using Stripe test mode; do not enable live mode until business policies and real acceptance tests pass.

## Database: read before any migration

The approved additive migration prisma/migrations/20260906_transport_lifecycle/migration.sql was applied to the configured Neon database and recorded as applied. It adds driver location timestamps/accuracy/category and booking merchant ownership, readiness, handover and lifecycle fields, with a merchant-link backfill.

0_init was reported unapplied although the initial schema already exists. Compare the actual schema and establish the correct migration baseline before any migrate deploy. Do not reset the shared database, replay 0_init, or reapply the transport migration blindly. No additional schema change was made for the deployment or merchant cleanup.

## Concrete outstanding work / review targets
1. Add genuine driver contention tests, one-active-job tests, merchant readiness sequencing, GPS freshness/accuracy/proximity checks, both pickup and recipient OTP flows, expiry/replay tests and refund retries.
2. Fix the collection fixtures; ensure collection regression still works with new merchantStatus.
3. Complete handover code recovery. Driver workflow counts attempts, but the older /api/bookings/[id]/otp handler still uses its earlier four-digit regenerate/verify logic. Reconcile it with six-digit codes, attempts, ownership, pickup vs delivery stages and rate limits.
4. Driver category is stored and enforced, but the UI does not yet provide a complete validated vehicle/category onboarding flow. Drivers default to go.
5. Browser watchPosition is foreground-oriented. Background/locked-device tracking and actual mobile deployment are not built/verified. The page tells drivers to keep it open.
6. notifyOnlineDrivers still broadcasts notifications to ONLINE/BUSY drivers. The jobs/claim endpoint filters eligibility, but notification fan-out must also be scoped to fresh nearby eligible drivers. An attempted replacement did not apply; inspect actual source.
7. Persist customer addresses/baskets through sign-in consistently. Basket drafts save items; delivery/ride addresses and some quote state are not yet restored.
8. Review stock and merchant admission: Product.available is a flag, not quantity reservation; merchant eligibility/opening times/service areas are not validated. Real merchant readiness is unverified.
9. Confirm pilot geography, approved ride/delivery tariffs, driver revenue share and test vs live payments with the owner. The asynchronous question was not answered before this handoff. Existing tariffs and 80% share are test assumptions, not approved commercial policy.
10. Transport live mode is gated by NOWWW_LIVE_TRANSPORT. Only enable after the above. There is a default 50 km maximum trip distance and 15 km driver pickup radius; a real pilot geofence is still needed.
11. Test cancellation/refund races and late webhook settlement. Refund requests are recorded in booking metadata, but durable recovery/alerts for failed refunds still need work. No real refund was performed during development.
12. Rate-limit public/paid-provider operations and cache Mapbox ETA requests; current tracking can request Directions on each fresh location poll.
13. Review JSON quote validation and circular module imports between agent-commerce and transport; a shared signing/quote module would make boundaries clearer.
14. Update Noah's server reply text: some replies still describe collection-only even though its basket now supports delivery.
15. Old /api/ride/estimate and directions fallback endpoints still exist for older consumers; the new TransportRequest uses /api/transport/quote instead. Remove misleading legacy paths or clearly distinguish non-bookable estimates.
16. Re-run all responsive, auth, merchant, driver and tracking browser checks on the latest source.
17. Test the full path with real test accounts, a real driver device/location and a merchant, plus Stripe TEST Checkout and actual webhook receipt. Do not claim physically verified fulfilment from mocked GPS tests.
18. Deployment access is resolved. Finish migration baselining before any further schema deployment.


## Completion acceptance criteria

- Regression failures resolved without weakening identity, ownership or payment checks; concurrency and invalid-transition tests added.
- Genuine test merchant and driver accounts complete onboarding, scoped product management and pickup address setup in an isolated environment.
- Delivery: customer quote -> explicit approval -> Stripe TEST payment and real webhook -> selected merchant preparation/readiness -> eligible driver claim -> verified pickup -> live tracking -> arrival -> recipient handover -> completion and correct earnings.
- E-hailing: quote -> payment -> single eligible driver assignment -> pickup verification -> trip -> arrival/completion and correct fare/earnings.
- Collection path also passes. Test no available drivers, stale/inaccurate GPS, denied location permission, disconnect/reconnect, duplicate requests, wrong/expired codes, unauthorized access, changed stock/price, cancellations, late/duplicate webhooks and refund retry/reconciliation.
- Demonstrate tracking on real driver/customer devices. Document foreground/background limitations explicitly.
- Owner approves pilot geography, tariffs, revenue share, merchant/driver admission, support process, monitoring and rollback plan.
- Attach reproducible test evidence and remaining limitations to the completion PR. Do not mark pilot-ready solely because the build or homepage succeeds.

## Code map
| Area | Main files |
|---|---|
| Visual theme | app/globals.css; components/theme/theme-provider.tsx |
| Home / branding | components/home/intent-home.tsx; components/site/noah-mark.tsx; components/site/bottom-nav.tsx |
| Typewriter suggestions | components/agent/use-rotating-suggestion.ts |
| Noah conversation / basket | components/agent/agent-order.tsx; components/agent/commerce-basket.tsx |
| Catalogue / signed product quote | lib/agent-commerce.ts; app/api/agent/{order,quote,confirm,collected}/route.ts |
| Ride / parcel quote and confirmation | lib/transport.ts; app/api/transport/{quote,confirm}/route.ts |
| Transport UI | components/ride/transport-request.tsx; app/ride/page.tsx; app/delivery/page.tsx |
| Driver dispatch / location | app/api/drivers/{jobs,me,live,earnings}/route.ts; app/driver/page.tsx |
| Merchant preparation | app/api/vendors/{me,orders/ack}/route.ts; app/merchant/page.tsx |
| Customer tracking | app/track/[id]/page.tsx; app/orders/page.tsx; components/map/live-map.tsx |
| Payment / cancellation | lib/payments.ts; lib/notifications.ts; app/api/checkout; app/api/webhooks/stripe; app/api/bookings/[id]/cancel/route.ts |
| Auth / session | lib/auth/identity.ts; lib/auth/demo-policy.ts; lib/supabase; lib/store.ts |
| Data model | prisma/schema.prisma; prisma/migrations |
| Tests | tests/agent-commerce.mts; tests/collection-flow.mts; tests/security-regression.mts |



## Historical documents

Older local readiness assessments and the 6 September handoff ZIP describe earlier states, including an obsolete deployment block. This document is the current release/continuation entry point. Secrets and private handoff archives are not part of this repository update.
