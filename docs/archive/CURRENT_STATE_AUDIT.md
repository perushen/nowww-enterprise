# NOWWW initial release assessment — 6 September 2026

**Recommendation: NO-GO.** Source inspection identifies payment, identity, tenancy, and workflow blockers. No capability is production verified by this assessment. The deployed UI is not evidence of transaction integrity.

Source: `C:/Users/om3ga/nowww-enterprise`, remote `perushen/nowww-enterprise`. Vercel project metadata identifies `nowww-enterprise`. Existing uncommitted landing, navigation, categories and licensed-page changes are preserved. Production parity with this local checkout has not been established.

## Current architecture

```mermaid
flowchart TD
  UI[Next.js 16 / React 19 customer, merchant, General, admin UI]
  UI --> API[Next.js route handlers]
  API --> Auth[Supabase auth + unsafe demo fallback]
  API --> DB[Prisma 7 / PostgreSQL]
  API --> Pay[Stripe Checkout and webhooks / demo payments]
  API --> AI[xAI Noah planner]
  AI --> Booking[Direct booking creation]
  API --> Maps[Mapbox and simulated driver positions]
  API --> Notify[Prisma notifications / polling]
  Mobile[Expo app] --> API
```

The schema contains User, Vendor, Product, Order, Driver, Booking and Notification. Booking is the operational object; Order is separate. There is no merchant foreign key on Booking, no dedicated ledger, no approval lifecycle, Mission or authorization object. Prices and totals are Float. No Python runtime or durable workflow engine was found in the inspected root structure.

## Release matrix

Classification is preliminary and based on source inspection. PARTIAL includes implemented code that has not been execution-verified. Absence claims below are limited to the inspected schema and route inventory.

| Capability | Status | Evidence / gap |
|---|---|---|
| Auth | BROKEN | `lib/auth/identity.ts`: untrusted headers accepted after failed/missing sessions |
| Profile / addresses | PARTIAL | User JSON address, auth sync, `/api/me`; address lifecycle unverified |
| Merchant onboarding | PARTIAL | `/api/auth/register`; upsert and arbitrary onboarding JSON |
| Merchant approval / branches | NOT IMPLEMENTED | No approval/branch models in schema |
| Catalogue / products | PARTIAL | Public catalogue and scoped product endpoints; no merchant approval filter |
| Inventory / availability | PARTIAL | Boolean availability only |
| General onboarding | PARTIAL | Driver profile and static onboarding checklist |
| General approval | NOT IMPLEMENTED | No approval state |
| General online/offline | PARTIAL | `/api/drivers/me`; role checks depend on unsafe identity resolution |
| Cart / checkout | BROKEN | `/api/bookings` trusts client totals; checkout accepts demo settlement |
| Payments | BROKEN | Unauthenticated checkout; completed session treated as paid; no provider idempotency key |
| Merchant order receipt / acceptance | BROKEN | Demand scoped by vertical, not merchant; acceptance moves PENDING to IN_PROGRESS |
| Dispatch | BROKEN | General acceptance requires PENDING, conflicting with merchant acceptance; claim race |
| Pickup / delivery | PARTIAL | General workflow and OTP exist; unauthorized OTP actions, missing atomic transitions |
| Tracking | MOCKED | Driver endpoint simulates motion and exposes positions/booking without auth |
| Refund | PARTIAL | Refund webhook exists; partial refunds incorrectly marked fully refunded; no refund request execution |
| Notifications | PARTIAL | Database fanout and polling; delivery, retries and privacy unverified |
| Support | NOT IMPLEMENTED | No support case model/route in inspected inventory |
| Noah | BROKEN | Model and fallback action directly create guest bookings without approval |
| Admin / enterprise | BROKEN | Demo bypass and default email allowlist; unsafe identity impacts authorization |
| Analytics | PARTIAL | Aggregations and health milestones; no evidenced transaction funnel |
| Audit log | NOT IMPLEMENTED | aiAgentLog JSON is not a durable operational audit ledger |
| Backups | PARTIAL | Provider settings and restore test not verified |
| Observability | PARTIAL | Console logs and health route; health overstates readiness based on flags |

## Blockers and security findings

| ID | Severity / priority | Code area | Remediation |
|---|---|---|---|
| AUTH-01 | Critical / P0 | `lib/auth/identity.ts`, `lib/auth/admin.ts`, Supabase middleware | Fail closed; require verified session; disable deployed demo identities/admin bypass |
| AUTH-02 | Critical / P0 | `/api/auth/register`, `registerUser` | Never fall back after auth failure or upsert an unauthenticated target account |
| ORDER-01 | Critical / P0 | `/api/bookings/[id]`, cancel, OTP | Require ownership/assignment; remove arbitrary status/payment edits |
| PAY-01 | Critical / P0 | checkout, payments, confirm | Disable deployed demo settlement; validate actor, provider paid status, amount, currency, booking linkage |
| TENANT-01 | Critical / P0 | vendors/me, vendors/orders/ack, notifications | Add authoritative merchant ownership, migrate safely, enforce isolation end to end |
| MONEY-01 | Critical / P0 | schema, bookings POST | Server-priced line items, integer minor units, immutable quote/order snapshots and ledger |
| AGENT-01 | High / P1 | agent/order | Read-only planning until deterministic approval and typed tool execution exist |
| TRACK-01 | High / P0 | drivers/live | Return only authorized mission telemetry; remove simulated live positions |
| FLOW-01 | High / P1 | vendor ack, drivers/jobs | Separate merchant readiness from assignment; atomic claims and state machine |
| PAY-02 | High / P1 | payments | Provider idempotency, event receipt log, reconciliation, partial refunds, failure recovery |
| OTP-01 | High / P1 | OTP and General completion | Attempt limits, lifecycle checks and atomic verification |
| OPS-01 | High / P1 | missing operational services | Approval, support, audit, backup restore, physical golden-path dry run |
| QUALITY-01 | Medium / P2 | repository-wide lint | Baseline 32 errors and 19 warnings; resolve without blanket rule suppression |

The baseline typecheck ran successfully. Baseline lint failed with 32 errors and 19 warnings. Build, authenticated integration, migrations, provider settlement, tenant isolation, backups and real delivery have not yet been verified. Existing `scripts/e2e-platform.ts` defaults to production and creates demo actors and transactions; it cannot establish production readiness safely as written.

## Seven-day dependency plan

This is sequencing, not a launch promise; each gate requires evidence.

1. Close identity, order-access and payment bypasses; add regression tests; establish build baseline.
2. Add safe migrations for merchant ownership, approval, integer prices and immutable order lines; prove clean-DB migration and isolation.
3. Implement server-priced, idempotent checkout and verified settlement; test duplicate, delayed and failed provider events.
4. Separate merchant acceptance from dispatch, enforce atomic assignment and delivery transitions; test concurrent claims and interrupted sessions.
5. Add refund operations, reconciliation, audit log, operator exception queue and support; verify notification failures do not corrupt transactions.
6. Scope tracking and pilot availability; verify environment, headers, monitoring and nonproduction backup restore; finish onboarding runbooks.
7. Run staging golden path with real provider test mode, then an explicitly coordinated physical dry run; close every P0/P1 before go-live.

## Necessary target architecture

Preserve the modular Next.js application and Supabase/Postgres/Stripe integration. Put verified identity, authorization, pricing, state transitions and audit at the application-service boundary. Add durable ownership, order lines, payment events and ledger records with additive migrations. Keep Noah read-only until scoped authorization exists. Introduce Mission incrementally after the transaction path works. Defer Python/Temporal extraction until an evidenced workload needs it.

## Evidence required for go-live

- [ ] Build, typecheck, lint and regression suites pass on the candidate commit.
- [ ] Clean-database migration and safe upgrade tested; production configuration verified.
- [ ] Verified auth, role enforcement and cross-tenant denial tests pass.
- [ ] Approved merchant catalogue and approved General onboarding work.
- [ ] Server-priced cart, checkout and provider settlement pass duplicate and failure tests.
- [ ] Merchant acceptance, assignment, pickup, delivery, tracking and reconciliation complete together.
- [ ] Refund, support, audit and notification failure paths work.
- [ ] Restricted categories and pilot geography enforced server-side.
- [ ] Monitoring and backup restore verified; privacy and terms reviewed.
- [ ] Physical dry run completed with customer, merchant, General and operator.
- [ ] Open P0 = 0 and open P1 = 0.

No box is checked solely because a page renders or a key exists.

## Post-audit implementation status
The baseline findings above describe the inherited code. See PRODUCTION_READINESS.md for the applied local fixes, final build/type/lint/test evidence, and remaining launch blockers. No production deployment was performed.

