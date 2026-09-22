# NOWWW production readiness — first hardening pass

**Recommendation: NO-GO. Work is local and has not been deployed.**

The existing NOWWW checkout was audited and patched in place. Prior uncommitted design changes were preserved. This pass closes specific security bypasses; it does not complete the 73-section production brief.

## Implemented

- Identity requires a verified Supabase subject. Authentication failure cannot fall back to caller-provided user IDs or email headers. Demo identities and payments are opt-in for local development/tests only, never Vercel or production.
- Admin access has no default email or production public-access escape hatch. Missing authentication cannot create a fake admin browser session.
- Registration no longer overwrites another account or falls back after provider failure. Verified actors can finish their own onboarding; clients handle email verification responses.
- Booking detail, cancellation, OTP and checkout require authenticated ownership or assigned-General access. Arbitrary booking/payment PATCH is disabled; operational endpoints remain the workflow boundary.
- Checkout confirmation requires the provider's paid status. Settlement validates booking, customer, session, currency and amount. Late settlement does not revive refunded bookings, and partial refunds are no longer recorded as full refunds.
- Payment status uses a conditional write so concurrent settlement calls cannot both update the status and initiate the notification fanout. Durable notification delivery and event storage remain outstanding.
- Tracking returns stored coordinates for an authorized active booking. Simulation and coordinate nudging were removed from that endpoint. Freshness is explicitly unknown until a telemetry timestamp is added.
- OTP generation uses cryptographic randomness and comparisons use timing-safe equality. Attempt limits remain outstanding.
- Noah's order endpoint only proposes actions; model output cannot create bookings. Persona text reflects this limit.
- Health reports release readiness as unverified; configuration flags alone cannot mark it ready. Raw database error details are not returned publicly.

## Verification

| Check | Result | Scope |
|---|---|---|
| Security regression suite | PASS, 16 tests | Actual route/service handlers with an isolated in-memory adapter; no live DB/provider access |
| Production build | PASS | Final npm run build compiled and generated routes successfully |
| TypeScript | PASS | Final production-build TypeScript phase and prior standalone typecheck |
| Focused lint | PASS | Security services/routes, regression suite and final onboarding/sign-in changes |
| Repository-wide lint | FAIL: 32 errors, 19 warnings | Existing React effect/purity, mobile import and unused-code findings remain |
| Local HTTP runtime | PASS, 6 checks | Main pages returned 200; anonymous booking/tracking and forged identity requests returned 401 |
| Provider settlement / clean DB migration / real E2E | NOT VERIFIED | Regression mocks do not establish these |
| Backup restore / physical delivery | NOT VERIFIED | Requires provider/environment access and real operators |

Run `npm run test:security` from the source project. Existing `npm run e2e` defaults to the live deployment and depends on demo accounts and payments; it was not run. Rewrite it for a dedicated test environment and verified sessions before using it as a release gate.

## Remaining launch blockers

1. **P0 — merchant tenancy:** Booking has no merchant foreign key; merchant demand, acceptance and notification fanout are scoped by service type. These need an authoritative merchant association and isolation tests.
2. **P0 — pricing and money:** client-supplied totals and Float money fields remain. Implement server-priced, immutable order lines and integer minor-unit amounts with a safe migration and ledger.
3. **P1 — fulfilment:** merchant acceptance moves PENDING to IN_PROGRESS while General acceptance requires PENDING. Assignment and lifecycle transitions have race conditions. Add merchant readiness and atomic assignment/state transitions.
4. **P1 — payments:** provider idempotency keys, durable webhook receipts, partial refund accounting, reconciliation and late-payment/cancellation compensation remain incomplete.
5. **P1 — onboarding:** merchant/General approval and suspended states are absent. Verified sign-up and resumable onboarding require integration testing against the configured auth provider.
6. **P1 — operational safety:** OTP attempt limits, pilot serviceability/restriction policies, support cases, audit events, monitoring and backup restoration remain outstanding.
7. **P1 — agent maturity:** real catalogue discovery, authorized cart preparation, Mission and typed policy-controlled execution still need implementation. Noah currently returns suggestions only.
8. **Unverified client behavior:** the legacy ride page still contains mock General selection; client maps and mobile flows require an end-to-end update for the tightened API access model. The whole UI has not been certified free of demo behavior.

No database migrations, production writes, payment transactions or deployments were performed. The existing deployment may still contain the pre-fix vulnerabilities until a verified candidate is released.

## Next implementation dependency

Add merchant ownership and server-priced order lines with safe migrations, then connect checkout, merchant acceptance, dispatch and delivery to that authoritative order. Do not enable a public pilot before its failure cases and financial reconciliation pass.

Local HTTP checks ran the final production build on 127.0.0.1:3107 with database/provider access disabled. The test server was stopped. Build warnings remain for workspace-root detection and deprecated middleware naming.

