# Enterprise development update — 8 September 2026

Status: implementation advanced; not certified production-ready. Deployed on 8 September 2026 with the mobile cache-recovery fix (source commit 46cc527; deployment dpl_AhPhk5iwS7BYyNmGKbY7TrFiYmWq). No new database migration, live order, payment, merchant fixture or provider credential change was made.

## Implemented

- Google, Apple and company SSO entry points; safe return paths; verified-subject account synchronization; client session hydration after callback.
- Login preserves saved name/phone instead of overwriting them from provider metadata. New auth-only profiles use an explicit non-dialable pending sentinel until contact setup; no invented phone number.
- Profile API and editor: authenticated owner only, name/SA phone/city validation, communication preference, preserved unrelated address data; email, role and subject edits rejected.
- Transactional customer/merchant/driver registration. Validate roles/services/contact details, bind verified email, preserve account identity, reject conflicting roles and prevent half-created role profiles.
- Verification returns to the chosen onboarding route. Safe draft fields are recoverable for 24 hours; passwords, bank references and document declarations are not persisted in browser drafts. Declarations are explicitly not verified documents or approval.
- Driver onboarding stores its selected category and no fabricated GPS. Route inputs survive sign-in; signed quotes and consent are reissued.
- Shared GPS eligibility rejects stale/future timestamps, invalid coordinates and inaccurate fixes. Driver availability queries exclude active jobs. Notifications use eligible drivers and persisted merchant ownership.
- Claim writes pin the observed location/category. Handover writes pin the verified code to prevent an old code racing a reset. Standalone OTP verification cannot bypass paid, GPS-bound lifecycle transitions.
- Six-digit customer/sender/merchant code recovery with atomic one-minute cooldown and stage/ownership restrictions. Merchant pickup codes excluded from customer booking responses.
- Collection fixtures now enforce the new merchant/status conditions; previous two failures resolved.

## Validation

46 isolated regression tests pass across commerce, collection, security, profiles, GPS dispatch and ride/parcel lifecycle. The lifecycle adapter serializes and rolls back simulated transactions; it does not establish PostgreSQL isolation under real load.

Production build and TypeScript passed; focused lint and the final recovery-control production build passed. Local mobile browser checks: 11 passed for sign-in options, SSO email validation, profile form saving, three onboarding entry links, ride quote prerequisites, overflow and runtime errors. Profile API responses were isolated browser mocks. No real provider login, paid trip or physical delivery was performed.

## Remaining work

1. Activate and test providers: see SSO_SETUP.md. Desktop automation cannot initialize; no management connector available. Company IdP metadata/domain still needed.
2. Owner targets South African users. Current contact validation and address discovery target SA; actual availability depends on genuine merchants/drivers. Approved tariffs/revenue shares and an enforced service-area policy remain outstanding. Do not claim nationwide supply or enable live transport merely from this target market.
3. Keep live transport gated until real Stripe TEST checkout/webhook/refund and physical merchant/driver/customer journeys pass.
4. Complete merchant/driver approval and suspension, document uploads/review, verified phone/contact recovery, stock reservation, money/ledger migration, durable notifications/refund recovery and rate limits.
5. Baseline existing 0_init migration history before schema work. Do not reset the shared database.
6. Test PostgreSQL contention under parallel clients, reconnects, failed notifications, refund races and webhook replay. Complete native/background tracking; browser GPS still requires the page to remain open.
7. Finish monitoring, operational support/escalation, backups/restore drill and launch rollback process.

The earlier HANDOVER.md retains historical deployment details. This document supersedes its test failures and items implemented above, not its unresolved provider/financial/operational checks.

## Mobile frontend recovery deployment

Both custom domains were verified in a mobile-sized browser: current home copy, latest Apple sign-in entry, /refresh redirect and non-cacheable worker-retirement responses. /refresh clears cached app resources while preserving cookies and profile storage. A simulated legacy-worker test confirmed that worker replacement exits the obsolete frontend. An actual affected user device was not available for testing. SSO provider activation remains unverified.

## Omnibar ride initiation

Ride prompts and street/airport destinations now open /ride with destination and optional pickup text. Home, global search and Noah chat share the parser. Mapbox suggestions load for carried addresses; the user selects the exact place, confirms pickup and reviews the fare. No booking is created by prompt submission. Parser regression suite: four new tests, full suite 50 passing. Production build and focused lint passed. Mobile home prompt through fare review passed with isolated geocoding/quote responses; desktop global search passed. Actual driver availability and payment remain governed by the existing confirmed transport flow.
