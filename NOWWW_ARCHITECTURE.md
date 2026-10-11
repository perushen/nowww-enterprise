# NOWWW architecture

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Current reviewed runtime source: `58c2705c5c30a460b2e449a36577d5e5dd2abed5`; [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) passed web, actual disposable PostgreSQL and mobile checks. These are engineering results, not deployed/provider/merchant/delivery or TRL proof.
Source-based architecture assessment, 9 October 2026. Describes the existing candidate, not a proposal or production certification. Initial source head and actual validation are recorded in NOWWW_SYSTEM_AUDIT.md and NOWWW_TEST_REPORT.md.

## Runtime and authority

NOWWW is a Next.js App Router modular monolith deployed on Vercel, with an Expo client consuming the same authenticated API. Vercel configuration specifies `cpt1` and no-store API responses. Domain libraries hold commerce, inventory, payments, merchant, dispatch, support and notification behaviour. Prisma 7 uses the PostgreSQL `pg` adapter and lazily connects on first request; compilation alone cannot establish database connectivity. Actual database hosting/remote schema must be inspected; Supabase Auth/storage does not imply that the application database is hosted by Supabase.

Supabase verifies session identity; Prisma `User` ties external identity to approved customer/merchant/driver/admin roles. API routes apply ownership/role checks. Admin allowlisting and the product-evidence endpoint's verified AAL2 guard must not be generalized to all privileged routes. RLS verification is an additional defence, not a replacement for server-side ownership when privileged DB connections bypass policies.

```mermaid
flowchart TD
  C["Web and Expo customers"] --> A["Authenticated Next.js API"]
  W["Signed WhatsApp webhook and linked account"] --> A
  A --> G["Validated commerce/domain services"]
  G --> D["PostgreSQL: authoritative records"]
  G --> P["Paystack hosted checkout and verified callbacks"]
  G --> V["Vertex recommendations and Mapbox routing"]
  Q["Scheduled recovery and notification queues"] --> G
  M["Merchant, General and admin portals"] --> A
```

## Domain boundaries and durable records

| Domain | Core records | Implementation responsibility |
| --- | --- | --- |
| Identity/onboarding | User, Vendor, Driver, OnboardingDocument | `lib/auth`, onboarding and Supabase/storage clients; verified identity, approval and owned documents |
| Catalogue/evidence | Product, ProductAudit, Vendor | Vendor CRUD/import/stock; operator-reviewed dietary metadata, confirmed prices, proposal exclusion |
| Cart/quote/order | CommerceCart, Booking, OrderLine, InventoryHold, BookingEvent | `commerce-cart`, `agent-commerce`, `inventory`; owner/version checks, signed quote, immutable line snapshots, hold lifecycle |
| Payment/reconciliation | PaystackAttempt, PaymentEvent, LedgerEntry, Payout, PayoutRecipient | Paystack/payments/ledger/payout/recovery; server-created checkout, signed receipts, cent-based accounting and explicit payout flags |
| Merchant fulfilment | Booking merchantStatus | Paid → pending acceptance → preparing → ready; distinct from delivery and payment state |
| Dispatch/delivery | Driver, DispatchOffer, Booking/BookingEvent | Radius waves, approved available drivers, recent precise GPS, atomic accept, collection/handover verification |
| Support/conversations | SupportCase/Message, Conversation/Participant/Message | Owned cases, internal-note restrictions, staffed admin escalation and retention |
| Notifications/channel recovery | Notification, PushDevice, NotificationDelivery, OpsHeartbeat, WhatsAppInbox/Thread/LinkCode | Durable queues, retries and receipt/heartbeat proof; channel consent and account linkage |
| Rewards/finance extensions | RewardEntry, Referral | Separate funded credit/accounting; sandbox must not establish real financial entitlements |
| Safety extensions | ResponderOrg/Member, SafetyCase/Event | Separate verified paid/private service gates; external partners not inferred from UI |

Profile validation exposes name/services/pickup, not trading hours or merchant service-zone configuration. Product has no structured variant model and Vendor has one owner user, not staff memberships. A stock API exists but ordinary counted-stock/pack editing is not exposed on the inspected merchant page. Fixed-pack SKUs/single-owner operation can be scoped explicitly; enforced serviceability/hours and independent routine merchant operation remain acceptance gates.

## Commerce flow and invariants

The server constructs a priced quote from eligible merchant products and current constraints. Customer approval confirms the owned versioned cart; final validation locks merchant/product rows and persists immutable `OrderLine` cents and an `InventoryHold`. A single merchant/category is one checkout/order; multi-store plans are separate payments, not a consolidated split payment. Current selection is a bounded heuristic, not a global cheapest/serviceability optimum.

Product price and legacy Booking total remain float columns; transactional calculations use validated integer cents, immutable snapshots and `totalCents`. Historical fallback floats must be reconciled; a universal decimal-storage conversion is not claimed. `stockRemaining` is unreserved count; null explicitly means untracked. Expired unpaid reservations release once; paid/refunded cancellation alone does not assert that physical goods came back.

Paystack checkout happens server-side and stores an attempt/reference. A redirect cannot set paid authority. Provider receipt verification, attempt/amount/currency/mode binding, state transitions and idempotent ledger entries must be exercised against the actual provider. Payment, merchant and delivery are orthogonal; paid does not mean delivered. The evidence register separates test mode from live settlement, and payouts require independent approval/configuration or documented manual reconciliation.

Merchant readiness gates dispatch. Existing dispatch is semi-automated radius offer waves with approved drivers/fresh GPS and recovery timeouts; it is not merely a manual list nor an unconditional automatic delivery guarantee. Driver acceptance is followed by collection/trip/arrival and verified handover completion. Delivery proof, failed delivery and return procedure still require staffed device rehearsal.

Noah uses bounded recipes/constraints/catalogue matching and optional Vertex reasoning. Recommendations cannot directly write payment/inventory/authoritative orders. Shared tools and cart validation gate actions. Authorised controlled Google research and native multilingual voice are not established by the installed Google SDK.

## Release and resilience constraints

Vercel's committed recovery/push cron entries are daily; operational cadence relies on an external five-minute scheduler. Shared rate counters, durable inbox/queues, redacted structured request logs and OpsHeartbeat exist. Config flags/health receipts are evidence inputs, never standalone release certification. Recovery can expire orders or retry refunds/payouts; it is not a harmless endpoint to invoke just for proof.

CI separately runs hermetic tests, real disposable PostgreSQL invariants and Expo screen checks. Build runs `prisma generate` and Next build only. Migration workflow is deliberately dispatched, status-first and confirmation-gated; Supabase storage policies have a separate workflow. Preserve append-only history. Stage upgrade/restore before production; rollback needs checkout paused and inventory/payment reconciliation because old writers may not enforce new holds/cart rules. No additional microservice or paid service is necessary merely to document these domain boundaries.

