# NOWWW — architecture for scale

From a 3 + 3 pilot in Umkomaas to thousands of merchants, thousands of
drivers, many zones and large transaction volumes. Written 3 October 2026
against the code as it stands, not a generic diagram: every "today" below
names the file it was read from.

**What this is not.** It is not something to build before the pilot. The
pilot proves the money rail with real people (`docs/PILOT.md`, Gates A and
B); rebuilding the platform underneath it in the same week is how a pilot
fails. Phase 0 below is the only part for now, and every later phase opens
on a gate measured in production, not on a date.

**How to read it.** Section 1 says what to keep, section 2 what breaks first
and at what volume, section 3 the target, sections 4–12 each area you asked
about, section 13 the order, section 14 the decisions that are the owner's.

---

## 1. What already holds, and must be kept

These were built carefully and are the foundation; a rewrite that loses them
is a regression however modern it looks.

| Property | Where | Why it matters at scale |
| --- | --- | --- |
| Double-entry ledger; a settled booking sums to zero | `lib/ledger.ts`, `LedgerEntry` | An imbalance is a detectable fault, at any volume |
| Amounts from immutable order-line snapshots, never the product table | `lib/ledger.ts`, `OrderLine` | A price change can never rewrite history |
| One Paystack reference per attempt; timeouts never create a second charge | `lib/paystack-payments.ts`, `PaystackAttempt` | Exactly-once money-in under retries |
| Signed webhook receipts as evidence | `PaymentEvent`, `lib/webhook-receipt.ts` | Readiness is derived, not claimed |
| Append-only booking lifecycle events | `BookingEvent`, `lib/booking-events.ts` | The start of a general audit trail |
| Logs that cannot carry personal data (closed field type, scrubbed text) | `lib/observability.ts` | POPIA holds however many log lines there are |
| Noah may look and prepare; consequential tools need explicit confirmation and write an audit event | `lib/agent/contract.ts` | The guardrail every AI agent added later inherits |
| Idempotent recovery sweep | `lib/recovery.ts` | Safe to run as often as needed |
| Offers in waves, nearest first, explainable | `lib/dispatch-offers.ts` | Fairness that can be audited |

## 2. What breaks first, and at roughly what volume

Ranked by when it bites. Volumes are estimates for planning, to be replaced
by measurements from Phase 1's metrics.

| # | Limit today | Where | Breaks around | Symptom |
| --- | --- | --- | --- | --- |
| 1 | ~~**Functions run in `iad1` (Virginia)** for South African users~~ **Moved to `cpt1` (Cape Town) on 3 October, beside the database** | `vercel.json` `regions` | Was: every request | Was: 200–300 ms added per database round trip |
| 2 | **The recovery and push workers run once a day** (02:00, 02:15) unless an external scheduler calls them | `vercel.json` `crons` | Now | Lapsed offers and stuck refunds wait up to a day |
| 3 | **Pooling unknown.** The client opens its own connections, and nothing in the code or docs says production's `DATABASE_URL` is Supabase's pooled address | `lib/prisma.ts`, `.env.example` | ~50–100 concurrent functions, if unpooled | "Too many connections" under a burst |
| 4 | **Dispatch loads every online driver in the country** and filters by distance in code, each wave | `lib/dispatch-offers.ts` | ~2,000 online drivers | Slow offers; full-table scans per order |
| 5 | **Every Noah message loads up to 3,000 products** into memory and scores them in code | `lib/agent-commerce.ts` (`DISCOVERY_LIMIT`) | ~3,000 products in total (≈ 15 supermarkets) | Products past the cap invisible; slow answers |
| 6 | **Driver positions are written to Postgres** every report | `app/api/drivers/me/route.ts` | ~5,000 online drivers (≈ 250 writes/s) | Write load and row churn on the main database |
| 7 | **Rate limits are one Postgres upsert per request** | `lib/rate-limit-store.ts` | ~200 req/s on limited routes | Hot rows; the limiter becomes the load |
| 8 | **Side effects run inline in the request** (notify, push, offer) | `lib/notifications.ts`, routes | Any provider slowdown | A slow push provider slows checkout |
| 9 | **No zones.** One dispatch radius, freshness and fee setting for the whole country | `lib/pilot-config.ts` | The second town | Durban's settings are Umkomaas's |
| 10 | **Audit covers bookings only** | `BookingEvent` | First dispute about an approval, a payout or a price | "Who changed this?" has no answer |
| 11 | **No metrics, traces or alerts**; logs only | `lib/observability.ts` | Now | An outage is learned from a customer |

## 3. Target architecture

One deployable application stays the right shape well past the pilot; what
changes is what sits around it. Splitting into microservices is not on this
list until a module has a reason (a different scaling profile or team) that
the data shows.

```
 Customers · Merchants · Generals · Operators · WhatsApp
        │  web (Next.js)      app (Expo)      Meta webhooks
        ▼
 ┌──────────────────────────────────────────────────────────────┐
 │  Edge (Vercel, region co-located with the database)          │
 │  proxy: session refresh, CORS, request id, zone resolution   │
 └──────────────────────────────────────────────────────────────┘
        ▼
 ┌──────────────────────────────────────────────────────────────┐
 │  Application — one codebase, strict module boundaries        │
 │  Identity · Merchants & Catalogue · Orders · Dispatch ·      │
 │  Payments & Ledger · Payouts · Notifications · Support ·     │
 │  Control Room · Noah (orchestrator + specialist agents)      │
 │  every write: idempotency key → transaction → outbox row     │
 └──────────────────────────────────────────────────────────────┘
        │                 │                    │
        ▼                 ▼                    ▼
 Postgres (primary,  Redis (positions GEO,  Workers (outbox relay,
 pooled; read        rate limits, idempo-   dispatch waves, push,
 replica for         tency cache, locks)    reconciliation, payouts,
 analytics/search)                          SLA timers) — queue-driven
        │
        ▼
 Object storage (documents, product photos)   Search (Postgres FTS +
 Observability: OpenTelemetry → traces, metrics, logs; SLO alerts   pg_trgm per zone → dedicated engine later)
```

## 4. Zones (multiple geographic areas)

**Model.** A `Zone` table: name, boundary (a polygon, or a set of geohash
cells to start), time zone, currency, status (`planned`, `pilot`, `live`,
`paused`), and every number that is now global in `lib/pilot-config.ts`:
dispatch radius and wave sizes, location freshness, merchant acknowledgement
deadline, delivery tariffs, operating hours, SLA targets.

- Every merchant pickup, driver and booking carries a `zoneId`, set by the
  server from coordinates, never from the client.
- `pilotConfig()` becomes `zoneConfig(zoneId)`, read through a short cache.
  Launching a town is a row and an operator checklist, not a deployment.
- Operators see and act per zone; a zone can be paused (orders refused with a
  plain reason) without touching others.
- Cross-zone trips (a ride from Umkomaas to the airport) belong to the pickup
  zone; tariffs say how far out of zone a driver may be sent.

## 5. Merchants at thousands

- **Onboarding as a pipeline with states and owners** (submitted →
  documents complete → verified → catalogue loaded → test order → live), each
  transition an audit event with an actor. The steps exist
  (`docs/PILOT.md` "Merchant #1"); this makes them countable per zone.
- **Catalogue import** stays all-or-nothing (`lib/merchant-import.ts`) and
  gains: create-or-update by the merchant's own SKU (today names are
  create-only, deliberately, because a silent reprice moves money — the update
  path must show the merchant a price diff to approve), scheduled re-import
  from a merchant's feed, and per-product availability toggles at volume.
- **Search, not loading.** Replace "load 3,000 products and score them"
  (§2 #5) with a query: Postgres full-text plus `pg_trgm` on product name,
  description and aisle, filtered by zone and merchant eligibility, returning
  the top N. Noah, Explore and the agent tools all call the same search. A
  dedicated engine (OpenSearch, Typesense) only when Postgres measurably
  cannot keep the latency target.
- **Merchant health per merchant**: acceptance rate, time to acknowledge,
  cancellations, stock-outs, complaints — the inputs to SLAs (§9) and to
  operator attention, not to automatic penalties without a human.

## 6. Orders and transaction volume

- **Idempotency keys on every write a client can retry** (checkout, confirm,
  accept, payout send): the key and the response stored for 24 hours, so a
  double tap or a retried request returns the first answer. Payments already
  behave like this; everything else should.
- **Transactional outbox.** Every state change writes its consequences
  (notify the merchant, open a dispatch wave, push a message) as rows in the
  same transaction; a worker relays them. A slow push provider can then never
  slow a checkout, and nothing is lost if a function dies after commit (§2 #8).
- **The booking state machine stays the single authority**
  (`lib/booking-lifecycle.ts`); workers call it rather than updating status
  directly.
- **Volume.** At 100,000 orders a day (≈ 20/s at peak), Postgres is
  comfortably sufficient on one primary with a pooler. Partition `Booking`,
  `BookingEvent`, `LedgerEntry` and `Notification` by month past ~50 million
  rows; archive closed months to cheaper storage on a POPIA-approved schedule.

## 7. Drivers and dispatch

- **Live positions in Redis** (`GEOADD` per zone, each entry expiring after
  the freshness window), not Postgres rows. Postgres keeps a sampled trail
  for disputes, written by a worker. Fixes §2 #4 and #6 together: finding
  drivers near a pickup becomes one `GEOSEARCH` within the wave radius.
- **Waves, nearest first, stay** — explainable is a feature. Add, per zone:
  acceptance-rate-aware wave sizing, and a fairness report (offers and
  earnings per driver per day) that an operator reads before anyone tunes a
  ranking. Any change to who is offered what is a dispatch-fairness decision
  (constraint 7).
- **Supply and demand per zone**, live: online Generals, open requests,
  median time to accept. Surge pricing is a money decision and is not
  implied here.

## 8. Payments and payouts

The ledger is already the right design. What scale adds:

- **Daily reconciliation** against Paystack's settlement report: every
  successful transaction matched to a `PaymentEvent` and ledger entries, every
  transfer to a `Payout`; mismatches raised to an operator, never auto-fixed.
- **Payout batches** per zone on a schedule, with the same "can't tell —
  check first" stance the payout screen has today on an unknown result.
- **Provider abstraction** at the boundary already used for Paystack and
  Stripe, so a second provider is an adapter, not a rewrite. (Crypto remains
  out: a second provider and an FSCA question, per the handover.)
- **Multi-merchant single payment** (directive §9 option B) changes refunds
  and payouts and stays an owner decision.

Every item here alters money movement and needs the owner's yes before code.

## 9. SLAs and SLOs

Promises to people (SLAs) rest on measured objectives (SLOs). Proposed
starting objectives, per zone, to be confirmed after a month of Phase 1 data:

| Objective | Target | Measured from |
| --- | --- | --- |
| API availability (non-5xx) | 99.9 % monthly | request metrics |
| Checkout and quote latency | p95 < 800 ms | traces |
| Noah answer latency (no model) | p95 < 1.5 s | traces |
| Payment confirmed after customer pays | p99 < 60 s | `PaymentEvent` → booking |
| Merchant acknowledges a paid order | p90 < 5 min | `BookingEvent` |
| Driver accepts an offer | p90 < 3 min | `DispatchOffer` |
| Payout initiated after settlement | T + 1 business day | `Payout` |

Each has an error budget and an alert when the budget burns too fast. A
merchant SLA (acknowledge within N minutes) is enforced by the timer worker
that already exists in spirit (`merchantOverdue` in `lib/pilot-config.ts`):
the order is escalated to an operator, never silently cancelled.

## 10. Audit trails

Generalise `BookingEvent` into an append-only `AuditEvent` for every
consequential action, in every domain: approvals and suspensions, document
views by operators, payout recipients and sends, price and catalogue
changes, role and permission changes, zone configuration, Control Room case
actions, and every confirmed Noah tool call (`auditEvent` is already declared
per tool in `lib/agent/contract.ts`).

- Fields: actor (type and id), action, subject, zone, request id, before and
  after as hashes or minimal diffs — never personal data in the clear.
- Append-only enforced in the database (no `UPDATE` or `DELETE` grant for
  the application role), with each row carrying the hash of the previous one
  in its stream, so tampering is detectable.
- Retention set per category with POPIA in mind, and an export an auditor
  can read.

## 11. Monitoring

- **OpenTelemetry** in the application: a trace per request with the request
  id already returned to callers (`x-request-id`), spans for database, Redis,
  Paystack, Mapbox, Vertex and Meta calls.
- **Metrics**: rate, errors and duration per route; business metrics per
  zone — orders per minute, dispatch success, payment confirmation lag,
  payout backlog, Noah fallbacks and refusals.
- **Synthetic checks** of `/api/health` and one end-to-end test order per zone
  per hour against a test merchant, from outside the platform.
- **Alerts that page a person** only for SLO burn and money anomalies
  (ledger imbalance, unreconciled payment, payout stuck); everything else to a
  dashboard. Each alert links its runbook (`docs/OPS.md`).
- The log rules in `lib/observability.ts` carry over to traces and metrics:
  no personal data in attributes, enforced by type.

## 12. AI orchestration — Noah as a team of specialists

The design that keeps Noah trustworthy at scale is the one already in place:
**the model proposes, the server authorises.** What scale adds is
specialisation, evaluation and budgets.

**Orchestrator and specialists.** Noah routes each request to the narrowest
competent specialist, each a set of deterministic tools with an optional
model behind it, never the other way round:

| Specialist | Does | Deterministic core (exists or to build) |
| --- | --- | --- |
| Safety | Danger first, before anything | `lib/safety.ts` (exists) |
| Meal and shopping planner | Recipes, lists, multi-store baskets | `lib/meal-plans.ts`, `lib/recipes.ts` (exists) |
| Catalogue | Find, compare, substitute | search (§5) |
| Logistics | Rides, parcels, timing | `lib/ride/*`, quotes (exists) |
| Order care | "Where is my order", changes, refunds requests | booking state machine (exists) |
| Support triage | Classify, route, draft replies for an operator | `SupportCase` (exists) |
| Merchant assistant | Catalogue import help, stock, hours | merchant import (exists) |
| Operations copilot | Summaries for operators; never acts alone | audit + metrics (§10–11) |

**Rules every specialist inherits** (from `lib/agent/contract.ts`):
real products and server prices only; consequential actions need the
customer's explicit confirmation and leave an audit event; no allergen,
halaal or medical claims beyond what the store states; general knowledge
labelled as such; danger answered before any request.

**Evaluation before release.** The acceptance prompts in
`docs/POLISH_PROMPT.md` become an evaluation suite run on every change to a
prompt, a model or a specialist: expected plan, expected refusals, expected
safety behaviour, and cost and latency per answer. A model upgrade ships
only if it passes.

**Budgets and fallbacks.** Per-answer token and time budgets; a cache for
repeated catalogue questions per zone; when the model is slow or off, the
deterministic path answers (as it does today), never an apology.

**Data.** What leaves the platform for a model provider stays the decision
it is today (`NOWWW_ALLOW_EXTERNAL_AI`), and customer memory waits on the
POPIA decision in `docs/DIRECTIVE_DECISIONS.md`.

## 13. Order of work, with gates

| Phase | Opens when | Work | Done when |
| --- | --- | --- | --- |
| **0 — pilot safety** (now) | — | Check the database region and set Vercel's function region to match it; check that `DATABASE_URL` is Supabase's pooled (transaction-mode) address, keeping the direct address for migrations only; external scheduler every 5 minutes for recovery and push; `docs/PILOT.md` as written | Health not blocked; Gate A passed |
| **1 — foundations** (20 + 20) | Gate A and Gate B passed; two weeks without a money incident | Zones (§4); outbox and worker (§6); idempotency keys (§6); Redis for positions, rate limits and locks (§7); OpenTelemetry, metrics and the first SLO dashboards (§9, §11); `AuditEvent` (§10) | A second town launched by configuration; SLOs measured for a month |
| **2 — growth** (hundreds of merchants) | Phase 1 SLOs met for a month | Catalogue search (§5); merchant pipeline and health (§5); daily reconciliation (§8); read replica; Noah evaluation suite and specialists (§12) | Search p95 within target at 100k products; zero unreconciled transactions for a month |
| **3 — scale** (thousands of merchants, several provinces) | Phase 2 targets held; volume measured past Phase 2 capacity | Table partitioning (§6); payout batches per zone (§8); disaster recovery in a second region with a tested restore; extract a service only where data shows the need | Restore drill passed; SLOs held at peak |

Each phase is shipped the way this repository already works: small,
independently revertible commits; a guard proven by breaking what it guards;
nothing marked done that was not run.

## 14. Decisions that are the owner's

1. **Where the database lives** (South Africa or elsewhere), and therefore
   the function region — a data-residency question under POPIA as much as a
   latency one.
2. **Redis and observability providers** (each a new processor of data, and a
   cost).
3. **SLA promises** made to merchants and customers, and what happens when
   one is missed.
4. **Anything that moves money differently**: payout schedules, one payment
   across several stores, surge pricing, a second provider.
5. **Dispatch ranking changes** beyond nearest-first.
6. **Retention periods** for audit events, positions and messages.
