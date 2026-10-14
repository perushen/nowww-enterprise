# Working pilot target: 16 October 2026

The owner requested a working merchant dashboard, General dashboard and ride
vertical within four days, starting 12 October in South Africa. Paystack
business documents have been submitted; approval is pending. This is a delivery
target, not a statement that provider approval or TRL 7 has been obtained.

14 October follow-up: [PR #46](https://github.com/perushen/nowww-enterprise/pull/46)
adds reviewed web/native account-race and refreshed-fare fixes, actual EAS UUID
binding and release dotenv preflight. Its replacement signed APK passed the
original Android35 light/dark anonymous runtime and tracking guards; see the
[current evidence and milestone table](BUILD_COMPLETION_STATUS.md). Merchant/
operator acceptance remains overdue and General/device acceptance is due today.
The target is unchanged; physical/provider gates remain outstanding. The PR44
figures later in this roadmap are historical rather than the latest checkpoint.

Use the canary and expansion gates in [PILOT.md](PILOT.md): one agreed,
approved merchant and a staffed canary first. FreshStop Umkomaas is the intended
first merchant, subject to agreement. Food Lover’s Market remains a proposal
until its own approval. A storefront illustration or indicative price is not
merchant confirmation or a partnership.

## 12 October: ship and verify the combined build

- Integrate the two storefront commits from PR #41 with onboarding correction
  and removal of Explore’s delivery-address gate.
- Verify both storefronts in light/dark at phone/desktop sizes, including
  search, aisle filters, sorting, pagination and closed proposal ordering.
- Make merchant and General update failures visible; retain failed-action
  messages and ignore older reads after a successful action.
- Invalidate a slow ride quote when its route changes. Lock the route during
  confirmation and retain the created request for payment retry.
- Align General code entry with the server: passenger pickup code for a ride;
  sender pickup and recipient handover codes for a delivery. Do not change
  approval, dispatch, payment, pricing or handover rules on the server.

## 13 October: merchant and operator acceptance

Responsible participants: the owner’s named operator and the agreed merchant.

1. Sign in from an actual phone, upload required documents and confirm the
   operator can inspect the uploaded object and approve the application.
2. Save the merchant’s actual pickup pin. Import or enter the merchant-approved
   catalogue, confirm prices, publish checked products and upload a real photo.
3. Reopen the storefront and check its photo, aisle, price and available/hidden
   state against the merchant dashboard, in both themes.
4. Rehearse order acceptance and preparation in provider test mode. Record the
   merchant and customer status changes and the collection or delivery handover.
5. Keep proposals closed until the documented go-live prerequisites are met.

## 14 October: General and delivery acceptance

Responsible participants: the operator and an approved General with a handset.

1. Complete document review and approval. Confirm an unapproved General cannot
   go online or receive an actionable offer.
2. Go online with device permission. Verify fresh GPS and actual dispatch
   visibility, including a stationary General and returning after screen lock.
3. Confirm an offer reaches the handset. Check scheduler heartbeats and the
   queued push receipt; an in-app alert alone does not prove push delivery.
4. Accept a staffed test delivery, reject an incorrect pickup code, verify the
   correct pickup code, arrive and verify the recipient code before completion.
5. Check the completed job, earnings and balanced ledger. Rehearse lost signal,
   expired offer and operator intervention without silently losing an action.

## 15 October: rider acceptance

Responsible participants: a customer, approved General and the operator.

1. Select two actual Mapbox addresses within the approved service area, choose
   an eligible ride tier and check the road route and signed fare.
2. Change the destination while a quote is loading: no old fare may reappear.
   Switch tiers: the new tier needs its own signed review and explicit approval.
3. Make a provider test payment using Paystack’s documented test checkout.
   Verify the current-mode signed webhook and resulting payment state. A
   browser fixture, a configured key or a success redirect is not evidence.
4. Follow actual General assignment and tracking, passenger pickup verification,
   arrival, completion and recorded earnings. A ride needs no recipient code.
5. Rehearse unavailable General, quote expiry and interrupted checkout. Retrying
   payment must reuse the request already created.

## 16 October: operational demonstration and release decision

Run the read-only hosted preflight, then the staffed canary from PILOT.md. Gate A
requires a real paid order that confirms through the provider. Gate B requires
the reconciled payout evidence described there. Record the deployment commit,
participants’ roles, timestamps, redacted booking reference, payment receipt,
merchant preparation, physical collection/delivery or completed ride, earnings,
payout/reconciliation and any incidents.

Without provider approval and actual operational demonstration, the correct
result is **test rehearsal complete / live pilot blocked**, not TRL 7. Submitted
business documents do not establish approval. Do not change live payment keys
or provider-mode controls through this build task.

## Current external dependencies

The subsequent non-payment swarm added native merchant/General update recovery,
account-scoped cancellation and tracking retirement, native signed-fare review,
read-only merchant acceptance auditing, stricter EAS preflight and scheduler
diagnostics. CI now compiles Android and exercises the native screens in both
themes. These changes preserve the existing server payment, approval, pricing,
dispatch and handover contracts.

PR #44 is deployed as `8bfe6e1`. The source-authorized five-minute Actions
scheduler selects operations plus push and retains its emergency opt-out.
The production binding check succeeds, but actual worker run
[38362262432](https://github.com/perushen/nowww-enterprise/actions/runs/38362262432)
returned 401 / `token_mismatch` for both workers against the canonical origin.
Align the existing secure cron bindings using [OPS.md](OPS.md), then require
successful calls and two natural heartbeat advances. Recurring cadence is
blocked; the operations heartbeat cannot replace financial recovery proof.

Both pilot stores still need real merchant agreement, named operator access,
document inspection, confirmed stock/prices, real photo upload, shop-door pin
verification and staffed acceptance. Run `npm run merchant:preflight` following
[MERCHANT_ACCEPTANCE.md](MERCHANT_ACCEPTANCE.md); passing automated receipts
still requires participant evidence.

Android bytecode compilation succeeds. The separate
[internal APK workflow](INTERNAL_ANDROID_PILOT.md) builds without an Expo login
using validated public auth settings and an internal package/certificate.
The [completion record](BUILD_COMPLETION_STATUS.md) now links a signed APK and
successful Android35 emulator launch in both themes, including cold/warm native
tracking guards. The actual [provider diagnostic](PROVIDER_ACCESS_CHECK.md) found all
selected Expo/Firebase/Vercel/Supabase management bindings unavailable to its
production job. Managed production signing, closed-app push, background GPS,
real sign-in/storage and app links still need existing project access and a
handset. Review/save the cloud configuration draft, then publish it before reuse.

The 12 October read-only check of `https://nowww.co.za` passed database reachability,
locked admin access, an email sign-in receipt and configured payments (4/9).
It failed configuration readiness, current-mode signed Paystack webhook proof,
live payment mode, recovery heartbeat and push scheduler readiness (5/9).
These must be resolved before the real-money canary.

The cloud setup draft records `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_MAPBOX_TOKEN`, plus access to
`api.github.com` and `api.mapbox.com`. The owner should bind the **staging**
project’s public values in environment settings and save/publish the setup.
Do not paste credentials into chat. Real inbox, storage, routing, device and
provider UAT still need those configured services and participants.

## Repeatable local verification

Latest release PR #44: `ci` passed both typechecks, lint, 1,486 unit
tests and the production build. PostgreSQL verification passed 46 integration
tests and 107 domain, 22 lifecycle, 32 onboarding, 14 rate-limit and 42 RLS checks.
Browser verification passed 6 onboarding, 8 storefront and 16 pilot journeys
plus the delayed-poll regression. Smoke passed 9/9 and platform API checks 45/45.
The native checks passed 26 ride and 20 dashboard cases in light/dark, all 18
screen mounts and an Android Metro/Hermes export (1,491 modules, 53 assets).
Seven actual-module location/HTTP races passed with synthetic SDK/session
boundaries and a real loopback stalled response body. These are local and
synthetic-provider results, not the live operational gates.

```bash
npm run ci
npm run verify:all
# Start the rebuilt application with npm start, then:
npm run verify:onboarding:browser
npm run verify:storefront:browser
npm run verify:pilot:browser
npm run smoke
npm run e2e
```

The browser commands use installed mobile dependencies and Chromium, refuse
remote targets and intercept synthetic API responses. Their ignored reports
identify that live providers were not verified. The database command uses a
disposable loopback database and simulated provider seams, proves actual
database/domain/ledger behaviour and removes its fixtures. Never point fixture
verification at production.

For the deployed application, use only the read-only check:

```bash
SMOKE_BASE_URL=https://nowww.co.za NOWWW_PILOT_LIVE_PAYMENTS=true npm run pilot:preflight
```

Passing preflight means `CHECKS_PASSED_UAT_REQUIRED`; the staffed demonstration
and the owner’s release decision still supply the operational evidence.
