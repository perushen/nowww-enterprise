# Caltex Freshstop Umkomaas — first merchant pilot

Updated 8 September 2026. Onboarding meeting: 9 September 2026. Target pilot week: 14–20 September 2026.

## Decision today

Merchant setup and catalogue preparation can proceed. Public paid delivery is NOT yet signed off. A working screen, configured integration or passing isolated test is not evidence of a settled payment or completed physical delivery. This document supersedes older readiness summaries for the changes described here.

No Caltex/Freshstop merchant account, product, contract acceptance or branding permission has been invented or published. The proposed merchant name comes from the owner. Its authorised contact, exact pickup entrance, catalogue, hours, service radius and driver supply are pending confirmation.

## Tomorrow's onboarding session

1. Confirm the authorised representative, store trading name and their verified email and +27 phone. Record commercial and brand permissions through the agreed LOI process. The platform does not execute or accept the LOI.
2. Open https://nowww.co.za/onboard/merchant on the representative's device. Complete account verification and retain recovery access. Use email sign-in until any intended social provider has passed a real login test.
3. In https://nowww.co.za/merchant, select and save the exact store pickup entrance. Confirm its map position with the store. Set GROCERY for food and convenience items.
4. Add the first 10–20 approved items using their actual descriptions and selling prices. New products default to hidden. Verify each item and price with the store before enabling availability. Do not publish regulated products through the general grocery category.
5. Demonstrate editing a price, hiding an unavailable item, receiving a paid test order, preparing it and marking it ready. The store must not hand over goods on an unpaid order.
6. Nominate the primary and backup order operator; agree opening hours, preparation time, packing, substitutions/out-of-stock process, support escalation and the pilot radius. These are not assumed agreed by signing up.
7. Arrange a customer, merchant operator, driver and NOWWW operator for the full dry run. Record device/browser, timestamps, test booking ID, payment reference and outcome without copying secrets or customer OTPs into shared reports.

## Implemented in this candidate

- Store setup checklist and existing exact-address picker.
- Hidden-by-default new catalogue products, price and supported-category validation, product editing and availability controls with error reporting.
- Product mutations scoped to the authenticated merchant. Other-store edits return 404; anonymous access is denied.
- Store name/services/pickup validation; related changes are transactional and pickup updates preserve existing profile/onboarding metadata.
- Delivery quote pickup contains only address/coordinates, not the owner's onboarding metadata.
- Existing signed, server-priced basket; explicit checkout approval; payment-gated preparation; merchant readiness; driver claim; separate pickup/recipient codes; GPS-bound lifecycle and tracking.
- Own interim NOWWW distance tariff, shared between fare displays and authoritative transport quotes. Delivery no longer uses the Go passenger tariff.

## Interim tariffs (ZAR)

Fare = max(minimum fare, base + road kilometres × rate). No per-minute fee, booking surcharge or simulated surge. Version: nowww-interim-2026-09-08. These are NOWWW interim rates, not a representation of Uber/Bolt prices. Old signed quotes remain valid for their original short expiry.

| Tier | Base | Per km | Minimum |
| --- | ---: | ---: | ---: |
| Go | 12.00 | 9.50 | 35.00 |
| Comfort | 18.00 | 12.50 | 48.00 |
| XL | 28.00 | 15.50 | 75.00 |
| Black | 45.00 | 22.00 | 140.00 |
| Moto | 8.00 | 6.50 | 25.00 |
| Standard delivery | 12.00 | 6.50 | 25.00 |

Example: 5 km standard delivery is R44.50; 10 km is R77.00. Product prices are additional. A listed tier is not a promise of an approved available vehicle. No live-mode enablement, payout split or additional fee policy was changed. Revisit unit economics with actual pilot journey costs.

## Release gates for next week

| Deadline | Work / evidence | Owner | Current status |
| --- | --- | --- | --- |
| 9 Sep | Verified merchant login, correct pickup, approved hidden catalogue, operator training | Store representative + NOWWW | Pending real store onboarding |
| 10 Sep | Real Stripe TEST checkout, signed webhook settlement, duplicate event, failed payment and cancellation/refund reconciliation | Engineering + payment account owner | Unverified; configuration is present |
| 10 Sep | Approved driver identities/vehicles, customer and merchant access; service radius and hours agreed and enforced | Operations + engineering | Pending; no approval/suspension or hours enforcement yet |
| 11 Sep | Stock reservation/out-of-stock handling, durable notification/refund recovery, financial audit trail | Engineering | Incomplete |
| 11 Sep | Physical dry run: order → payment → prepare → ready → driver → pickup code → live GPS → recipient code → completion | Store + driver + customer + NOWWW | Not performed |
| 12 Sep | Failure drill: no driver, GPS loss, missed merchant alert, unavailable item, rejected order, duplicate checkout, refund | Engineering + operations | Isolated cases tested; real drill pending |
| 13 Sep | Monitoring/alerts, support owner, incident procedure, backup restore and rollback rehearsal; no unresolved critical defects | Engineering + operations | Unverified |
| 14 Sep | Explicit go/no-go against recorded evidence and agreed limited capacity | NOWWW owner | Not approved for public paid pilot |

If a gate fails, keep onboarding/catalogue preparation open and postpone paid fulfilment. Do not enable live transport merely because the launch date arrived. E-hailing requires its own passenger journey dry run; merchant delivery testing does not establish ride readiness.

## Known engineering dependencies

- Google/Apple/company SSO provider activation and real callback tests remain unverified; company IdP metadata/domain absent.
- Merchant/driver review, approval and suspension need authoritative persisted state and enforcement, not self-declared checkboxes.
- Opening hours and geographical serviceability need server enforcement. Current route-distance limit alone does not define an Umkomaas operating area.
- Inventory reservation, immutable money ledger, durable notification retries and refund reconciliation remain incomplete. Current product availability is a manual flag, not a stock counter.
- Browser GPS requires a connected foreground page; background/native tracking is not certified.
- Existing initial migration history must be safely baselined before schema evolution. Never reset or replay 0_init against the shared database.
- A nationwide target audience does not establish nationwide supply.

## Validation evidence

8 Sep: 56 isolated regression tests passed, including merchant ownership, invalid prices, metadata preservation, fare minimums, reconciliation to cents, and existing payment/fulfilment tests. TypeScript and focused lint passed. Production health on both custom domains reported database up, configured Supabase/Stripe/Mapbox/AI, webhook configured, and enterprise.ready=false. Anonymous merchant and admin API reads returned 401. Configuration checks do not verify transactions.

Final build/browser/deployment results are appended below when complete. No real merchant data or live transaction was created by these tests.

## Source and continuation

Project: C:/Users/om3ga/nowww-enterprise
Repository: https://github.com/perushen/nowww-enterprise
Branch: codex/enterprise-onboarding-transport

Merchant: app/merchant/page.tsx, app/api/vendors/me/route.ts, app/api/vendors/products/route.ts, lib/merchant-validation.ts.
Fares: lib/ride/products.ts, lib/ride/tariffs.ts, lib/transport.ts, lib/agent-commerce.ts.
Tests: tests/merchant-setup.mts, tests/interim-tariffs.mts and existing suites.

Run: npx tsc --noEmit; npx tsx --test tests/*.mts; npm run build. Tests use isolated adapters; do not run the legacy fixture-writing e2e/pilot-ready scripts against production.

Final local validation: production build and focused lint passed. Mobile browser checks passed for hidden product creation, price editing, publishing, dashboard reload, no horizontal overflow and no runtime errors. API responses in the browser test were isolated; no production merchant or product was created. The dashboard now waits for saved session hydration before deciding whether to redirect. Stores with only hidden products are excluded from public discovery.

Deployment: source commit 05867cc pushed to codex/enterprise-onboarding-transport and deployed as dpl_8QyFGpRiMi5gBzJULUREMMx19rYA. Both nowww.co.za and www.nowww.co.za returned the updated merchant UI in mobile browser verification with isolated session/data responses. No actual provider login or paid order is established by this check.
