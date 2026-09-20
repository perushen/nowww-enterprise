# NOWWW pilot gap matrix

> **20 September 2026 update.** Three domains this matrix did not cover at all —
> chat, gamification and an agent tool contract — are now built and tested on
> `claude/agentic-commerce-e2e-nw7b26`. Two of the three items in "Dependency order
> for the remaining work" below are closed: the migration sequence now replays onto
> a clean database with an empty diff, and `main` is deployed. See
> [docs/AGENTIC_COMMERCE_2026-09-20.md](docs/AGENTIC_COMMERCE_2026-09-20.md) for
> the measured gates, the verification commands and the rollback. The changed rows
> are marked **(20 Sep)**. Where this header and the matrix below disagree, this
> header is newer.
>
> | Capability | Status | Evidence |
> |---|---|---|
> | Role-scoped chat | **BUILT (20 Sep)** | Customer ↔ General and customer ↔ store, derived from the booking, authority re-derived per request, contact details redacted on the way in, closure with a support window, 90-day retention, operator reads audited. Web and Expo. `tests/chat.mts` |
> | Rewards ledger | **BUILT (20 Sep)** | Credit as lots with derived remainders, expiry that removes only what is left, clawback that records a shortfall rather than a debt, redemption that the merchant does not fund. Off by default. `tests/rewards.mts` |
> | Referrals and anti-abuse | **BUILT (20 Sep)** | Paid after the friend's first completed order plus a hold, one attribution per account enforced by a unique index, shared-handset and velocity signals held for an operator with a written reason |
> | Agent tool contract | **BUILT (20 Sep)** | Allow-listed, schema-validated, permission-aware, tenant-scoped; consequential tools need explicit confirmation and name their audit event; registry-level tests assert no tool can order, pay, dispatch or message, and that none discloses a code, number, address or email. `tests/agent-tools.mts` |
> | Clean-database migration replay | **DONE (20 Sep)** | All 20 migrations replay onto an empty PostgreSQL 16 database; `migrate diff` against `schema.prisma` is empty |
> | Real-database verification | **NEW (20 Sep)** | `npm run verify:db` — 46 checks against real PostgreSQL, asserting on what the database itself did. Previously every suite was fully stubbed |
> | Push expiry and channels | **FIXED (20 Sep)** | Every Expo push used a 120-second TTL, correct for an offer and wrong for everything else; a message to a phone in a tunnel was dropped. Expiry and Android channel now follow the notification's purpose |
> | Mobile CI gate | **FIXED (20 Sep)** | `mobile/package-lock.json` was out of sync with its own `package.json`, so `mobile-typecheck` could not install at all and the gate was dead |
> | Lint | **FIXED (20 Sep)** | The pre-existing `any` in `tests/paystack.mts` is typed rather than suppressed; 0 errors |
> | Real payment, real handset, real handover | **STILL UNPROVEN** | Unchanged. No provider, no device and no physical handover has been exercised, and no amount of further code changes that |

Compiled 8 September 2026 from the working tree of
`C:/Users/om3ga/nowww-enterprise`, branch `codex/enterprise-onboarding-transport`,
base commit `3529c57`.

This branch is **nine commits ahead of the `NOWWW_HANDOFF` snapshot** on the
Desktop. Several items the handoff lists as outstanding (six-digit handover
codes, atomic driver claims, merchant readiness gating, GPS freshness) are
already implemented and covered by tests. Where this document and the handoff
disagree, this document reflects the code that is actually on disk.

## Phase 0 baseline (measured, not asserted)

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` | PASS — 243 tests, 0 failures |
| `npm run lint` | PASS — 0 errors, 0 warnings (was 12 errors, 7 warnings) |
| `npm run build` | PASS |
| `npm run ci` | PASS — now runs lint and the test suite, which it did not before |
| `npm run typecheck:mobile` | PASS — the Expo app is now inside the gate for the first time |
| Live schema vs `schema.prisma` | Identical — empty diff |
| Recorded migration history vs live schema | **Repaired** — 10 migrations, all recorded applied, empty diff. See `MIGRATION_BASELINE.md` |
| Real Stripe TEST checkout and webhook receipt | NOT RUN |
| Real driver device, real merchant handover | NOT RUN |
| Production deployment | BLOCKED — `TEAM_ACCESS_REQUIRED` |

All 243 tests are isolated: they use an in-memory adapter and stubbed providers.
No test touches a database, Stripe, Mapbox or a device.

## Matrix

Status meanings. **BUILT** = implemented and covered by an isolated test.
**PARTIAL** = implemented but incomplete or unproven. **ABSENT** = not present.

### Identity and access

| Capability | Status | Evidence / gap |
|---|---|---|
| Verified identity, fail closed | BUILT | `lib/auth/identity.ts` returns null on any auth failure; demo headers require dev/test, no `VERCEL_ENV`, and `ENTERPRISE_DEMO` |
| Admin lock | BUILT | `lib/auth/admin.ts` — no default allowlist, no production public bypass |
| Role model | PARTIAL | `USER / VENDOR / DRIVER / ADMIN`. No `OPERATOR`. `requireRole` grants ADMIN every role's actions, including driver job actions |
| Cross-tenant isolation | BUILT | `tests/tenant-isolation.mts` drives every ownership-bearing route with two of each actor and the wrong one of the pair. Reads of another actor return 404 rather than 403, because a 403 confirms the record exists. No isolation defect was found |
| **Merchant approval** | **BUILT (added this pass)** | `Vendor.approvalStatus`. An unapproved merchant is absent from the public catalogue and from Noah baskets, and cannot act on its own paid orders |
| **Driver approval** | **BUILT (added this pass)** | `Driver.approvalStatus`. An unapproved driver cannot go online, is not notified, is not a dispatch candidate, and cannot claim — re-checked inside the claim transaction |
| Suspension states | BUILT (added this pass) | `SUSPENDED` takes an idle driver offline immediately; a driver mid-job is left on the job and the operator is told |

### Money and payment

| Capability | Status | Evidence / gap |
|---|---|---|
| Server-priced quote | BUILT | HMAC-signed, customer-bound, ten-minute expiry, re-validated at confirm. **`POST /api/bookings` took the total from the request body and was the last path where a customer set their own price; it now refuses.** The quote remains a token rather than a persisted `Quote` row, which reconciliation compensates for |
| Integer minor units | PARTIAL | `Booking.totalCents` is authoritative and backfilled for every existing row; all ledger and line arithmetic is integer cents. `Booking.total` remains as a legacy float and reconciliation reports any drift between the two. `Product.price` is still `Float`, which is acceptable because a confirmed order no longer reads it |
| Immutable order lines | **BUILT (added this pass)** | `OrderLine` snapshots name, unit price, quantity and line total at confirmation. Nothing updates them, so a later rename or reprice cannot rewrite what a customer paid |
| Provider-verified settlement | BUILT | `validatePaidSession` checks booking, customer, session, currency and amount; success query parameters cannot manufacture payment |
| Checkout idempotency | BUILT | Provider idempotency key on quote-derived bookings, a conditional write in `markBookingPaid`, and a unique `providerEventId` so a replayed webhook cannot settle twice |
| Webhook signature verification | BUILT | `app/api/webhooks/stripe/route.ts` |
| **Durable payment event receipt** | **BUILT (added this pass)** | `PaymentEvent` records every provider event before it is acted on. A decided event short-circuits on replay; a failed one is allowed to retry; an unmatched or mismatched one is queued for an operator |
| Refunds | BUILT | Cancellation and dispatch failure both request an idempotent refund. A refund the provider did not complete is recorded as failed rather than as done, and retried by the sweep until it succeeds. A partial refund is recorded with its amount and queued for an operator; how to split one is a policy decision nobody has made |
| Ledger | **BUILT (added this pass)** | `LedgerEntry` in signed minor units. Settlement posts the customer charge, the merchant payable and a transport hold; completion releases the hold and splits it between driver and platform; a full refund reverses exactly what was posted. Every movement is idempotent by `reference`, and a settled booking sums to zero |
| Reconciliation and exception queue | BUILT | `/admin/payments` compares provider events, ledger entries and order state against each other: unmatched settlements, amount and currency disagreements, paid orders with no provider event or no ledger, ledgers that do not balance, minor-unit drift, order lines exceeding the order, refunds with no refund event, and events stuck unprocessed. Operators close an exception with a required note |
| Driver earnings source | BUILT (changed this pass) | `/api/drivers/earnings` reads the ledger instead of `aiAgentLog.transportCents`. A refund reverses the driver entry, so a reversed trip nets to zero with no special case |

### Fulfilment and dispatch

| Capability | Status | Evidence / gap |
|---|---|---|
| Merchant delivery lifecycle | PARTIAL | paid, merchant `PENDING`, `PREPARING`, `READY`, `dispatchReady`, claim, pickup code, arrive, customer code, complete. Covered by tests; never executed with a real merchant |
| Collection lifecycle | PARTIAL | `vendors/orders/ack` plus `/api/agent/collected` |
| Parcel lifecycle | PARTIAL | Separate sender and recipient codes, proven in `tests/transport-lifecycle.mts` |
| E-hailing lifecycle | PARTIAL | `/api/transport/quote` and `/api/transport/confirm` with real Mapbox road routes; a claim requires a matching vehicle category |
| Atomic driver claim | BUILT | Transactional conditional writes; concurrent-claim and one-active-job tests pass |
| Driver eligibility filter | BUILT | Approved, online, unassigned, fresh GPS, acceptable accuracy, inside the wave radius, matching vehicle category. Candidates are ranked nearest-first — deliberately simple and explainable rather than a learned ranking. **Still a radius, not a service-area polygon** |
| Offer lifecycle | **BUILT (added this pass)** | `DispatchOffer` with a deadline. Waves go to the nearest eligible drivers, capped per wave and widening each wave up to a configured maximum. A live wave makes the job exclusive to the drivers holding an offer; a lapsed wave reopens it. A claim supersedes the losing offers; declining is recorded |
| Dispatch failure recovery | **BUILT (added this pass)** | A scheduled sweep expires lapsed offers, opens the next wave, and once the dispatch budget is spent cancels the order, tells the customer and returns the money. An order can no longer sit in a false finding-a-driver state |
| Merchant response timeout | PARTIAL | A merchant sitting on a paid order past its window is chased once and escalated to the operator. **Deliberately not auto-cancelled** — whether to cancel a paid order a merchant has gone quiet on is an operational judgement, not a cron job decision |
| Handover codes | BUILT | Six digits, cryptographic randomness, timing-safe comparison, stage-specific, five-attempt lock, atomic sixty-second resend cooldown, stripped from driver payloads. Stored in plaintext, not hashed |

### Tracking, notification, operations

| Capability | Status | Evidence / gap |
|---|---|---|
| Customer tracking | PARTIAL | Real stored telemetry with an explicit freshness state; no fabricated movement |
| Driver telemetry | PARTIAL | The Expo app reports position on a background task with a foreground service, so tracking survives the screen going off. Accuracy worse than the server threshold is dropped rather than sent. **No offline queue and no `DriverLocation` history table**, and none of it is device-verified |
| Route and ETA | PARTIAL | Mapbox Directions is authoritative and now cached per booking, stage and quantised position (`lib/route-cache.ts`); a routing failure reuses the last answer and labels it. The cache is per process, so it is not yet a hard rate ceiling |
| Realtime transport | PARTIAL | Polling |
| In-app notifications | BUILT | Database inbox with polling |
| **Notification scoping** | **BUILT (fixed this pass)** | See below |
| Notification outbox and retry | **BUILT (added this pass)** | `NotificationDelivery` records one attempt per device, retried on an exponential backoff and abandoned after five so nothing retries forever. Queuing only writes rows, so an unreachable push service cannot delay the action that produced the notification |
| Web push and Expo push | PARTIAL | `PushDevice` plus both transports, and the Expo app now registers for a token and re-fetches its job list when one arrives. Web push is VAPID-signed and **payload-free** by design. A gone subscription or uninstalled app retires the device; an outage is retried. **Not yet verified against a real browser or a real handset** |
| Support cases | **BUILT (added this pass)** | `SupportCase` and `SupportMessage`. A customer, merchant or driver raises a case against a booking they are actually part of; severity is assigned by the platform and safety is always critical; internal operator notes are excluded by the query rather than filtered afterwards; resolving requires a reason the reporter can read. `/support` and `/admin/support` |
| Append-only audit | **BUILT (added this pass)** | `BookingEvent` records the event, actor type, actor, previous and next state for every lifecycle move. Nothing updates or deletes it, and `/api/admin/audit` exposes no write verb. Handover codes and payment secrets are never written to it |
| Operator control tower | PARTIAL | `/admin` has live operations, orders, approvals, payment reconciliation, support, a searchable audit trail, merchants, users and milestones. **No map, and pilot limits are reported by `/api/health` but not editable from the interface** |
| Analytics | BUILT | `/admin/analytics` answers the pilot questions from records: registrations, approvals, the payment and fulfilment funnel, dispatch success and median time to assign, money split straight from the ledger, and support volume by severity. **A rate over fewer than five observations is reported as unknown with a reason rather than as a percentage** |
| Observability | PARTIAL | Console logging and `/api/health`. No correlation identifiers, no structured logs |
| Recovery jobs and cron | BUILT (added this pass) | `/api/cron/recovery` runs the sweep: lapsed offers, next waves, dispatch give-up with refund, merchant escalation, and retry of refunds requested but never completed. Every step is idempotent and one failing step does not stop the others. **Needs `CRON_SECRET` set before it runs on a schedule** |

### Configuration, safety, surfaces

| Capability | Status | Evidence / gap |
|---|---|---|
| Pilot geofence | PARTIAL | Every limit now lives in `lib/pilot-config.ts`, read from the environment with documented defaults and reported by `/api/health` so the values in force are visible. **Still a radius rather than a service-area polygon, and not editable from the admin interface** |
| Tariffs | PARTIAL | Versioned constant `nowww-interim-2026-09-08`, no surge. **Not commercially approved** and not configurable by an operator |
| Feature flags | PARTIAL | `NOWWW_LIVE_TRANSPORT` gates live transport. No per-service flags |
| Rate limiting | PARTIAL | `lib/rate-limit.ts` covers billed routing, checkout sessions, driver telemetry, job actions, support cases, device registration and the public catalogue, on top of the existing handover-code cooldown. An authenticated caller is counted by account so changing network does not reset the allowance. **Held in process memory, so on a serverless deployment the effective limit is the policy times the number of live instances** — a real reduction in exposure, not a hard ceiling |
| Environment safety | BUILT (added this pass) | `configHazards()` in `lib/env.ts`, surfaced by `npm run env:check` and `/api/health` |
| Mobile driver app | PARTIAL | Sign-in, push registration, foreground and background location, the offer list with live countdowns, accept and decline, handover codes and the full trip lifecycle are written against the real API. **Never run on a handset** — see the honest limits below |
| Noah | PARTIAL | Deterministic local catalogue search into a typed quote-then-confirm path. The model cannot create a booking, and `/api/agent/order` makes no external call at all. **`/api/ai/recommend` did: it was unauthenticated, unlimited and billed per call, and forwarded a caller's location to xAI with no consent gate. It now requires a session, is rate limited, and sends nothing unless `NOWWW_ALLOW_EXTERNAL_AI=true`** |
| Legacy paths | PARTIAL | `/api/ride/estimate` and `/api/ride/directions` are retained for older consumers but now return `bookable: false` with an explicit notice. They are still separate code paths from `/api/transport/quote` |
| Accessibility, responsive, Lighthouse | PARTIAL | Previously measured on an older tree; not re-measured on this branch |

## Fixed in this pass

1. **Cross-tenant notification leak (P0).** `notifyPaymentReceived` announced
   every settled legacy order to every driver whose status was `ONLINE` *or*
   `BUSY`, and to every merchant in the same vertical.
   `notifyMerchantsForOrder` did the same at creation. One merchant order was
   therefore disclosed to its competitors, and drivers who could not legally
   claim the job were notified anyway. Fan-out now routes through the existing
   eligibility filter and the booking's own `vendorId`. Covered by
   `tests/notification-scope.mts`.
2. **Broken migration history (P0).** `0_init` cannot reproduce the live schema:
   it is missing four enum values, five `Booking` columns, two unique indexes and
   the entire `Notification` table. `prisma/migrations/20260908_baseline_repair`
   closes the gap idempotently — a no-op on the live database, corrective on a
   clean one. See `MIGRATION_BASELINE.md`.
3. **`SHADOW_DATABASE_URL` equals `DATABASE_URL` (P0, latent).** Prisma treats
   the shadow database as disposable and resets it during `migrate dev`, so that
   command would today destroy the live database. Nothing in the repository reads
   the variable, so the risk is latent rather than active, but `npm run env:check`
   and `/api/health` now report it and the check fails.
4. **Fabricated route geometry (P1).** `/api/ride/directions` returned an
   invented three-point polyline whenever Mapbox was unavailable — a road the
   vehicle would never take, offset by a hard-coded 0.004/0.003 degrees. It now
   returns a labelled straight-line distance with `geometry: null`.
5. **Unbounded paid routing calls (P1).** Tracking called Mapbox Directions on
   every poll, for every viewer, at a ten-second interval. `lib/route-cache.ts`
   caches by booking, stage and quantised driver position, and degrades to the
   last known ETA (clearly labelled in the tracking copy) when routing fails.
   Covered by `tests/route-cache.mts`.
6. **Lint to zero.** Eight unreferenced components were removed
   (`premium-landing`, `ai-command`, and five unused `components/wow` pieces); a
   synchronous `setState` inside an effect was fixed; unused variables were
   removed; and web-only rules were scoped away from the React Native project
   instead of being disabled globally.

7. **Actor approval lifecycle (P0).** Registration now only ever *submits*.
   `ApprovalStatus` (DRAFT, SUBMITTED, UNDER_REVIEW, APPROVED, REJECTED,
   SUSPENDED) gates the public catalogue, Noah baskets, merchant order actions,
   going online, dispatch notification, the job feed and the claim itself — the
   claim re-checks approval inside its transaction, so a suspension mid-request
   loses the race. Changing the vehicle or category an approved driver was
   approved for returns them to review and takes them offline. Operators decide
   at `/admin/approvals`; rejection and suspension require a written reason.
   Covered by `tests/actor-approval.mts`.

8. **Durable payment events and reconciliation (P0).** `PaymentEvent` is written
   before an event is acted on, with a unique `providerEventId` as the
   idempotency guarantee. A replay of a decided event short-circuits; a replay
   after a handler failure is allowed to run again, so a transient error is
   recoverable instead of permanently swallowed. A permanent mismatch is now
   distinguished from an infrastructure failure (`PaymentMismatchError`) and goes
   to the operator queue rather than into Stripe's retry loop forever. Partial
   refunds are recorded with their amount instead of being silently dropped.
   `/admin/payments` reconciles events against order state and closes exceptions
   with a required note. Covered by `tests/payment-events.mts`.

   Verified against the live database: 8 paid orders, 0 provider events, so all
   8 are correctly reported as paid-with-no-provider-event. They are demo/e2e
   artefacts, not real money.

9. **Immutable order lines and a ledger (P0).** `OrderLine` snapshots each
   confirmed line; `LedgerEntry` records signed minor units. Settlement posts the
   customer charge, the merchant payable and a transport hold. Completion
   releases the hold and splits it between the driver and the platform. A full
   refund reverses exactly the entries that were posted, so the booking nets to
   zero rather than being corrected by an invented line. Every movement is
   idempotent by `reference`, so a retried settlement or completion cannot pay
   anyone twice. `Booking.totalCents` is now authoritative and was backfilled.
   Driver earnings read the ledger instead of mutable booking JSON.
   Covered by `tests/ledger.mts`.

   The driver share stays configuration (`NOWWW_DRIVER_KEEP_RATE`, default 0.8)
   because it is not an approved commercial policy. The rate that produced each
   entry is written onto the entry, so history stays readable if it changes.

   Verified against the live database: all 33 bookings have `totalCents`, zero
   drift against the legacy float. The 8 paid orders predate the ledger and are
   correctly reported as having no entries.

10. **Append-only audit and an explicit lifecycle authority (P1).**
    `BookingEvent` records who moved an order, when, and from what state, for
    creation, payment initiation, settlement, payment failure, merchant
    preparation and readiness, dispatch opening, driver assignment and release,
    pickup verification, trip start, arrival, delivery verification, collection,
    completion, cancellation, refund request, refund outcome, and rejected or
    reissued handover codes.

    `lib/booking-lifecycle.ts` now declares which transitions are legal in one
    place. The conditional writes stay — they are what makes a concurrent move
    safe — but what is *permitted* is asserted before the write rather than
    implied by reading every handler. This is defence in depth, not a bug fix:
    the conditional writes already rejected an illegal move. What changed is
    that the rules are now readable in one file and testable without a handler.

    An audit write failure never undoes the move it was recording, and
    `/admin/audit` reports coverage so a silent audit failure becomes visible.
    Covered by `tests/booking-lifecycle.mts` and `tests/booking-audit.mts`.

    Verified against the live database: 15 auditable orders, 0 with history —
    all of them predate the trail, which is the expected reading.

10. **Dispatch offers, timeouts and recovery (P0).** `DispatchOffer` gives an
    offer a deadline, which is the thing a pull model cannot express: waves go
    to the nearest eligible drivers, a live wave makes the job exclusive to the
    drivers holding an offer, and a lapsed wave reopens it rather than becoming
    a dead end. `/api/cron/recovery` then does the work that has to happen
    *later*: expiring offers, opening the next wave, and — once the dispatch
    budget is spent — cancelling the order, telling the customer and returning
    the money. Refunds the provider did not complete are recorded as failed and
    retried until they succeed. Every step is idempotent, and one failing step
    does not stop the others. Covered by `tests/dispatch-offers.mts` and
    `tests/recovery.mts`.

    Every operational limit moved into `lib/pilot-config.ts` and is reported by
    `/api/health`, so the values in force are visible rather than assumed. None
    of them are approved commercial policy.

    Two deliberate non-decisions: a merchant sitting on a paid order is chased
    and escalated but **not** auto-cancelled, and a partial refund is **not**
    split automatically. Both are operational judgements, and a cron job should
    not be the thing that makes them.

11. **Push and durable delivery (P0).** Offer deadlines are meaningless if a
    driver with a locked phone never hears about one. `PushDevice` holds web
    and Expo registrations; `NotificationDelivery` records one attempt per
    device with a backoff, so a failure is visible and retryable rather than a
    line in a log. The recovery sweep flushes deliveries last, so a lapsed
    offer or a refund reaches the device within the same tick.

    Web push deliberately sends **no payload**. Encrypting one correctly means
    ECDH, HKDF and AES-128-GCM exactly to RFC 8291, and a subtle error there is
    invisible in testing and fatal in production. A payload-free push wakes the
    service worker, which fetches the content over its own authenticated
    session — so the content travels the same path as the in-app inbox and no
    push service ever holds it. Covered by `tests/push-delivery.mts`.

12. **Bearer identity and the General app (P0).** Identity was cookie-only, so
    no native client could authenticate at all — that, not the screens, was the
    real blocker. `resolveIdentity` now also accepts an
    `Authorization: Bearer` access token, verified with the auth service on
    every request rather than decoded locally, held to exactly the same bar as
    the cookie path: confirmed email, known local account, matched on the auth
    subject and never on email address. Covered by `tests/bearer-identity.mts`.

    On top of that the Expo app gained sign-in with tokens in the platform
    keystore, push registration, background location with a foreground service,
    and an offer list that hides an offer the moment its own deadline passes
    rather than trusting the last poll.

    The mobile project was outside every gate, which is how its config drifted
    two SDK versions behind its own types unnoticed. `npm run ci` now
    typechecks it.

13. **Live operations and the dry-run runbook.** `/admin/operations` is the
    screen a supervised pilot is supervised from: active trips with GPS
    freshness, orders waiting on a merchant or on dispatch, fleet state, and
    which orders the next sweep is about to cancel and refund. It refreshes on
    its own, because a pilot is watched rather than polled by hand.

    `PILOT_DRY_RUN.md` is the runbook for the first real end-to-end test: the
    configuration that must be true beforehand, the deliberate failures to
    provoke, and stop conditions that end the run rather than being written up
    afterwards as rough edges.

14. **Support cases.** The audit trail catches what the system can see. This
    catches what it cannot: a rude driver, a wrong item, a parcel left in the
    rain. A case can only be attached to a booking the person is genuinely part
    of, and an attempt on anyone else's is refused with a 404 rather than a 403,
    because confirming that order exists is itself a leak.

    Severity is assigned by the platform and never chosen by the reporter, or
    every case would arrive marked urgent. Safety is always critical however
    calmly it was written, and a safety report shows a notice saying plainly
    that NOWWW is not an emergency service, with the numbers that are. A test
    asserts that notice never implies help is on its way.

    Internal operator notes are excluded by the database query rather than
    filtered out afterwards, so a change to the response shape cannot leak them.
    Covered by `tests/support.mts`.

15. **Isolation proof and rate limits.** `tests/tenant-isolation.mts` drives
    every ownership-bearing route with two of each actor and the wrong one of
    the pair: reading another customer's order, editing another merchant's
    catalogue, acting on another driver's job, reading telemetry for an order
    you are not part of, and reaching an operator surface as an ordinary actor.
    It found no defect, which is the point — the individual suites each prove
    their own handler, and this one is what would catch a new endpoint shipped
    without an ownership test.

    Nothing was rate limited. `lib/rate-limit.ts` now bounds the calls that cost
    money on every request (Mapbox routing, provider checkout sessions) and the
    ones worth abusing (support cases, device registration, job actions, the
    public catalogue). Verified against the running server: exactly 60 catalogue
    reads allowed, the next refused with a `Retry-After`, and a different address
    unaffected.

    The store is per process, so on serverless the effective limit is the policy
    times the number of live instances. That is written into the module rather
    than implied, so nobody mistakes it for a hard ceiling.

16. **A footgun, and pilot analytics.** `scripts/e2e-platform.ts` and
    `scripts/pilot-ready.ts` create fabricated accounts, orders and payments —
    and defaulted to the **production** alias. `ALLOW_MOCK_DATA=true` gated the
    intent but never the destination, so the flag that felt like a safety check
    was also the one that armed the thing it protected against. The same applied
    to `db:seed`, which would have seeded the pilot database.

    `scripts/fixture-target.ts` now vets the destination separately and fails
    closed: local by default, anywhere remote needs a deliberate second flag,
    and production is refused outright. Verified by invoking each script against
    production and against the live database and watching it refuse.

    `/admin/analytics` then answers the pilot questions from records rather than
    from guesses. The rule that matters is what it does when it does not know: a
    rate over fewer than five observations is reported as unknown with a reason,
    and an empty ledger says so instead of reporting zero revenue. Covered by
    `tests/analytics.mts` and `tests/fixture-target.mts`.

17. **The last client-priced path, closed.** `POST /api/bookings` took `total`
    from the request body, so a customer could create an order at a price they
    chose and then pay that amount through checkout. No interface still called
    it — only a fixture script — but it was authenticated, reachable and live.
    It now refuses with an explanation, and `createBooking` and
    `upsertGuestUser` were removed with it rather than left as loaded guns.

    `generateOtp` also defaulted to four digits. Every real caller asked for
    six; the one that took the default was this path. The default is gone, so
    the length must now be stated.

    `scripts/e2e-platform.ts` existed to drive that fabricated lifecycle, and
    also asserted `enterprise.ready === true` — which health deliberately
    reports as false. It was stale in both directions. Rewritten to check what
    can honestly be checked without inventing money: 45 checks, all passing
    against a live server, including that the price path refuses and that the
    public catalogue actually throttles.

18. **An open door to a billed third party.** `/api/ai/recommend` had no
    authentication, no rate limit, and a configured `XAI_API_KEY`. Anyone on the
    internet could POST to it and spend the account. It also forwarded the
    caller's location and free text to xAI — the transfer that review explicitly
    refused — and returned the provider's raw error, which discloses account and
    key state.

    It now requires a signed-in caller, is rate limited on its own tight policy,
    and sends nothing outside NOWWW unless `NOWWW_ALLOW_EXTERNAL_AI` is set. The
    default is off: sending someone's location to a third party should be a
    decision that was made, not one that happened. Noah is unaffected —
    `/api/agent/order` searches the catalogue locally and never leaves.

    Writing the test exposed a second problem: the suite was making real
    outbound calls to xAI during `npm test`. `lib/ai/xai.ts` now has the same
    test seam as Prisma, Stripe and Supabase, so nothing leaves the machine.

    `npm run ci` also never ran lint or the tests — only typecheck and build, so
    a failing test could not fail the gate. It does now.

## Dependency order for the remaining work

1. **Run `PILOT_DRY_RUN.md`.** Everything below is guesswork until a phone has
   received an offer with the screen off, a card has actually been charged, and
   two people have completed a handover. More code is not the constraint.
2. ~~**Clean-database migration replay**, once PostgreSQL is available.~~
   **Done 20 September 2026**: all 20 migrations replay onto an empty PostgreSQL 16
   database and the diff against `schema.prisma` is empty. `npm run verify:db`
   additionally runs 46 domain checks against a real database.
3. ~~**An authorised deployment**, once the Git identity blocking Vercel is
   resolved.~~ **Done 16 September 2026**: Vercel deploys from GitHub, so merging
   `main` publishes.

Only the first item remains, and it needs people rather than code.

## Recommendation

**Still NO-GO for a public pilot — and as of 20 September the reason has narrowed
to one thing: nothing has met a real payment provider, a real handset or two real
people.** Chat, rewards and the agent contract have since been built and tested,
and the migration replay and deployment blockers are closed. The assessment below
is otherwise unchanged.

**Still NO-GO for a public pilot — but for a different reason than before.**

The gaps that made the original assessment a NO-GO are closed. Merchants and
drivers must be approved before they can trade or be dispatched. Money is
accounted for in integer minor units against an immutable line snapshot, with a
ledger that balances and a reconciliation queue that reports when it does not.
Provider events are durable and idempotent. Offers have deadlines, dispatch
gives up and refunds rather than pretending, failed refunds are retried, and
every lifecycle move is recorded in an append-only trail.

What remains is not a list of missing features. It is that **none of it has met
reality**:

- No real Stripe TEST checkout has been taken, and no real webhook has arrived.
- No browser and no handset has received a push.
- No phone has reported a background position, and no handover has happened
  between two people.
- The migration sequence has never been replayed on a clean database.
- Nothing is deployed; production still blocks on `TEAM_ACCESS_REQUIRED`.

173 isolated tests are evidence that the logic is coherent. They are not
evidence that the system works, because every provider, device and database in
them is a stub. The next honest step is not more code — it is a supervised dry
run with one merchant, one driver and one real card.

Two commercial decisions also remain unmade and are deliberately left as
configuration rather than guessed: the driver's share of the transport fee, and
the tariffs themselves.
