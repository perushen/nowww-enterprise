# Independent transport confirmation recovery review

Reviewed 25 October 2026. This is a source/design review and adversarial acceptance plan, not executed integration or hosted acceptance evidence.

## Confirmed source-level ambiguity

`verifyQuote` checks expiry before `confirmTransport` reads any existing booking or takes its `trip_<quoteId>` PostgreSQL advisory lock. Consider request A verifying immediately before expiry and then waiting for the lock, or committing with a lost acknowledgement. Repeated request B after expiry receives `409 confirmation_rejected` without checking whether A committed. The current web and native transport handlers clear their recovery markers on that response. The response only proves B was rejected; it cannot prove absence of A's commitment. Authentication failures likewise do not prove absence.

This sequence is established from the current call order, not yet reproduced against PostgreSQL in this increment. The independent integration suite will exercise the actual handlers, with a real PostgreSQL lock, once the implementer freezes the schema and the lead provides an isolated target.

Catalogue confirmation clients have the same broad rejection-clears-marker assumption (`mobile/src/useNoah.ts`, `components/agent/commerce-basket.tsx`, `app/order/page.tsx`). A transport-only fence does not resolve that separate domain.

## Required server invariants

1. Confirmation and operator resolution take the same exact booking-key advisory transaction lock, then read authoritative state. A resolved absence becomes a durable owner-bound fence checked by every transport creation path. A queue request alone is not a fence.
2. Existing owned bookings, including paid, completed and cancelled bookings, win over an absence resolution. Resolution preserves all booking, payment, dispatch, ledger and refund state.
3. A different owner cannot poison the real owner's quote by creating a request or fence. A bare quote ID is not proof of quote ownership. Owner-plus-quote fences or equivalent authenticated proof must prevent global quote tombstone impersonation without exposing the other owner's booking.
4. Only an authorized identifiable operator may decide. Nonblank bounded reasons, actor identity, timestamp and immutable result audit commit atomically with the fence. A real database audit-write failure must roll everything back.
5. Repeated requests and decisions are idempotent. Replays cannot reopen a fence, change the recorded reason, overwrite actor provenance, or create a second commitment.
6. Intake holds still allow existing commitment recovery and resolution. Resolution does not reopen GLOBAL/RIDE/PARCEL admission or bypass existing payment/area constraints for new work.
7. Fence retention accounts for already verified but delayed confirmations; quote expiry alone does not make deleting a fence safe. All lock acquisition paths use a consistent order.
8. Private persistence has no anonymous/authenticated direct table grants; all API reads and writes use scoped server authorization, minimal projections and no-store responses. Queue/request abuse receives bounded input and rate controls.

## Required client invariants

Only a validated exact-owner/exact-quote BOOKED result or durable NOT_CREATED/fenced result may clear the corresponding marker. Pending, 404, unknown, malformed, late, expired-auth and generic rejection responses must retain it. Saving a review request must not create an impression of a resolved obligation. Account, focus and operation guards must apply before and after secure-store work; old responses cannot clear a replacement quote or navigate a different account. Existing bookings route to their exact reference without promising cancellation or refund.

## Planned independent execution

Use a dedicated disposable loopback PostgreSQL target. Exercise both controlled lock orders (confirm wins and resolution wins), simultaneous confirmations, cross-owner queue poisoning, unauthorized decisions, replay, real audit-constraint rollback, existing paid/completed/cancelled preservation, service holds, and RLS/browser-role denial. Browser checks will cover pending/unknown and owner/quote-switched late responses plus exact terminal acknowledgement. These are pending, not passed. No hosted fixtures, provider settlement, live wallet or production writes are authorized by this review.

## Executed follow-up: rejection ambiguity reproduced

At 2026-10-25 04:40 UTC, an independent real-PostgreSQL test held the exact booking advisory lock, observed the first valid confirmation waiting, then sent the same signed token after expiry. The second actual handler returned `409 confirmation_rejected`; releasing the lock allowed the first handler to return 200 and create the booking. See `transport-expiry-race-reproduced.json` for source hashes/results and `transport-expiry-race-reproduction.mts` for the executed fixture. This confirms the backend rejection ambiguity; it is not a browser reproduction of the old marker-clearing branch. All scoped fixture rows were removed. The original source-only assessment above records the earlier review state.
