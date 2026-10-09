# NOWWW dependency map

Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Current reviewed runtime source: `58c2705c5c30a460b2e449a36577d5e5dd2abed5`; [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) passed web, actual disposable PostgreSQL and mobile checks. These are engineering results, not deployed/provider/merchant/delivery or TRL proof.
Assessment: 9 October 2026. Existing implementation is a modular monolith with domain libraries and shared PostgreSQL; this map does not propose new microservices.

```mermaid
flowchart TD
  A["Scoped hosting and isolated database"] --> B["Migrated candidate and owned actor sessions"]
  C["Approved merchant catalogue and service area"] --> D["Validated cart, stock hold and signed quote"]
  B --> D
  D --> E["Authorised Paystack sandbox checkout"]
  F["Configured provider webhook"] --> G["Signed receipt, payment state and ledger"]
  E --> G
  G --> H["Merchant accepts, prepares and releases"]
  I["Approved driver, fresh GPS and support owner"] --> J["Assignment, collection and delivery proof"]
  H --> J
  J --> K["Reconciliation and independent rehearsal review"]
  L["Security, workers, restore, load and staff drills"] --> K
  K --> M["Founder release decision"]
```

| Boundary | Actual modules/tables | Dependency and failure policy |
| --- | --- | --- |
| Identity | Supabase token verification; `User`, `Vendor`, `Driver`; `lib/auth/*` | Hosted auth configuration; no submitted role/customer ID is authority |
| Catalogue | `Product`, `Vendor`, `ProductAudit`; vendor product/import/evidence routes | Authorised merchant prices/sizes/evidence; proposals cannot become transactional data |
| Cart/order | `CommerceCart`, `Booking`, `OrderLine`, `InventoryHold`; agent quote/confirm, inventory | Version/owner/fresh prices/stock; atomic reservation; retries retain order identity |
| Payment/money | `PaystackAttempt`, `PaymentEvent`, `LedgerEntry`, `Payout`; Paystack/ledger/recovery | Credentials, signed provider receipts; hosted redirect is not payment proof; pending review rather than fabricated settlement |
| Merchant | Vendor orders/ack; merchant state alongside Booking | Paid first; preparation/readiness then dispatch; rejection must cancel safely and preserve refund evidence |
| Logistics | `DispatchOffer`, `Driver`, `BookingEvent`; offer waves/jobs/OTP | Approved available driver/fresh GPS/owned assignment; failover/escalation depends on workers |
| Notification/support | `NotificationDelivery`, `OpsHeartbeat`, `SupportCase`, conversations | Real channel credentials, queues and trained operator; message enqueued is not delivered |
| AI | Vertex/noah/recipes/constraints/tools | Catalogue backend is authoritative; research unavailable until approved adapter; purchase needs customer approval |
| WhatsApp | Thread/inbox/link codes; signed webhook/queue/shared cart | Meta approval, token/number/templates/opt-in; authenticated linkage before private commerce |
| Deployment | Vercel/CI, Prisma and Supabase SQL migrations | Build does not migrate DB; independent staging; secrets scope; compatible rollback with checkout paused |

## Parallel work and external gates

Local deterministic/transactional testing, security review, evidence validation and documents can proceed without provider credentials. Current staging runtime proof needs ACCESS-01/DB-01; real catalogue proof needs DATA-01; sandbox proof needs PAY-01; physical operations need DEL-01/STAFF-01. These are dependency gates, not permission to invent fixtures in production.

WhatsApp, voice and controlled research must use the same cart/order authority and cannot bypass core payment/approval rules. Web core can progress while external channel gates are unresolved, subject to an explicit recorded pilot scope.
