# NOWWW payment validation

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Assessment date: 9 October 2026. Payment launch verdict: **NO-GO — external provider and operational evidence remain missing**. Selected first-merchant pilot provider: **Paystack**. Yoco is excluded. Stripe remains existing legacy code, not a second new pilot provider. This report records implementation and local regression evidence; it does not activate a payment account, certify settlement terms or authorise live charges.

## Evidence classes

- **VERIFIED (engineering):** source inspected and named isolated regression tests passed in this audit. These tests use fake provider responses and synthetic data; they are not external signed-event or commercial proof.
- **PARTIAL:** implementation exists but the complete deployed/provider/merchant journey has not been demonstrated.
- **BLOCKED:** an external credential, account approval, authorised catalogue, environment access or operating decision is missing or unconfirmed.
- **NOT TESTED:** a representative scenario was not performed during this audit.

The founder reported completing Paystack compliance sections. This does not independently prove account activation, approved marketplace activity, settlement access, credential validity or deployed webhook delivery. Do not promote screenshots or key-presence booleans into payment-readiness evidence. Earlier successful CI belongs to its own exact SHA; the new patches below require candidate CI and reviewer sign-off.

## Inspected implementation

| Capability | Status | Actual source / limits |
|---|---|---|
| Server-created ZAR hosted checkout | VERIFIED (engineering), PARTIAL externally | `lib/paystack.ts`, `lib/paystack-payments.ts`, `app/api/checkout/route.ts`: authenticated ownership, proposal/unapproved merchant refusal, integer cents, durable `PaystackAttempt`, server secret, HTTPS checkout.paystack.com allowlist. Actual account accepts ZAR has not been demonstrated here. |
| Provider claim / retries | VERIFIED (engineering), PARTIAL under real concurrency | Unique booking/reference claim and conditional provider binding; original reference reused, uncertain verify failures refuse new sessions; migration/PG race proof is a separate requirement. |
| Authenticity / authoritative amount | VERIFIED (engineering) | Raw-body HMAC-SHA512 with constant-time comparison; server verify checks transaction success, attempt reference, booking/customer, exact amount, ZAR, test/live domain and transaction ID. Browser redirect is never sufficient. |
| Callback access isolation | VERIFIED (engineering) | `app/api/checkout/paystack/confirm/route.ts` requires signed-in customer owning the attempt; reference validation; no-store provider check. |
| Durable order and settlement | PARTIAL | Order exists before checkout; `markBookingPaid` advances payment independently of fulfilment. Immutable order lines and integer total drive accounting. Post-payment fanout errors are guarded and logged; full operational recovery and delivery confirmation need rehearsal. |
| Refund request / uncertain response | VERIFIED (engineering), PARTIAL externally | Persisted refund claim allows one POST; unknown response reconciles GET by refund/transaction rather than another blind POST. Only a provider-matching full processed refund reaches REFUNDED. Partial/unrelated refunds enter operator review. No refund was executed against the real provider here. |
| Refund state / accounting repairs in this audit | VERIFIED (engineering), NOT TESTED against provider | Persisted settled Paystack attempt controls actual charged cents after cancellation restores reward credit. Client confirmation distinguishes authoritative REFUNDED from PAID/PENDING. Durable matching processed refund proof is required; stale pending observations cannot erase it. |
| Qualified payment evidence | VERIFIED (engineering), BLOCKED externally | Generic `webhook:paystack` means authenticated reachability only. Matched authoritative settled charge/full refund records `webhook:paystack:test` or `webhook:paystack:live`. Unknown, pending and mismatched signed events do not prove commerce. Provider endpoint delivery and mode-qualified real receipt still need demonstration. |
| Reconciliation | PARTIAL | `app/api/admin/payments/route.ts` surfaces review/failed/stuck events, unbacked payments/refunds, amount/currency mismatch, missing/imbalanced ledger, cancelled paid refund exceptions. Daily provider settlement export, fees and bank-to-ledger reconciliation have not been demonstrated. |
| Test payments cannot become merchant payouts | VERIFIED (source), NOT TESTED in real account | `lib/payouts.ts` excludes Paystack test mode. Automated transfer switch is independently off by default; do not enable transfers merely because checkout works. Manual settlement is the pilot fallback subject to written operating terms and finance evidence. |
| Live activation | BLOCKED | `hasPaystack` gates live checkout on sk_live prefix AND `PAYSTACK_LIVE_ENABLED=true`; business approval and explicit founder authorisation remain prerequisites. |
| Web / WhatsApp shared commerce | PARTIAL | `lib/messaging/whatsapp-payment.ts` uses the same booking/provider checkout services. A payment link is hosted web payment initiated from WhatsApp, not native in-message payment. Actual approved messaging journey was not performed here. |

## Repairs and local verification

Inspected failure: a cancelled credited order whose original payment was R200 of a R250 total could be fully refunded while the confirmation API still returned `paid`. The ledger also read restored mutable credit as zero and could record a R250 charge despite the persisted provider attempt being R200.

Repair: use the paid provider attempt's immutable 20,000-cent charge for accounting; preserve the inferred original 5,000-cent credit split; require matching processed provider refund proof to return `refunded`; show this in the existing status component without changing the approved layout or branding. Refund attempt/event observations cannot downgrade processed evidence. Original settlement, completion accounting and full reversal serialize on the same Booking row under a PostgreSQL transaction. A refund reconstructs any missing base charge before reversal; a refunded replay repairs reversal in the same lock. PAID-state replay repairs the ledger without repeated notification fanout, and ledger failures propagate for provider retry after preserving the authoritative payment fact. A missing refund receipt during an in-flight refund is retryable, never permanently acknowledged as a mismatch. Qualified webhook receipts now distinguish authentic reachability from matched current-mode payment proof.

Local targeted command:

```sh
node --import tsx --test tests/paystack.mts tests/pay-paystack-cancel-credit.mts tests/payment-return.mts tests/ledger.mts
```

Observed after payment and crash-replay repairs: **53 passed, 0 failed**. This includes refunded/reversed callback replay, unbacked refund flag refusal, stale pending refund observation, qualified proof excluding unknown/pending/mismatch, preserved credited charge and full reversal, invalid persisted amount refusal, client refunded state and ledger-outage replay repair. Existing cases cover signature tampering, amount/currency/owner/mode mismatch, failed/abandoned verification, uncertain refunds, concurrent refund claim and cancellation during verify. Provider fetch and database operations in these suites are synthetic. Reward models absent from older isolated fixtures emit guarded logging; this is not evidence of working deployed reward recovery.

Additional targeted compatibility regression command (after faithful transaction/row-lock fixture updates):

```sh
node --import tsx --test tests/pay-stripe-cancel-refund.mts tests/payment-events.mts tests/security-regression.mts tests/transport-lifecycle.mts
```

Observed: **45 passed, 0 failed**. These isolated fixtures now model booking-lock lookup and unique ledger references; they do not establish PostgreSQL isolation. The earlier full-suite attempt exposed missing fake transaction interfaces, which were fixed without relaxing production locks. The full-suite re-run result belongs in `NOWWW_TEST_REPORT.md`.

Required independent checks: clean-install candidate CI, real PostgreSQL unique claims and state transitions, concurrent refund observations and event-create collision, plus the external provider and dressed-rehearsal checks below. This document does not count an unexecuted check as passed.

## Safe founder configuration

| Action | Exact dashboard / value | Why / acceptance evidence |
|---|---|---|
| Confirm test credentials securely | https://dashboard.paystack.com/ → Settings → API Keys & Webhooks → Test Mode | Actual secret starts `sk_test_`; enter directly into deployment secret settings. Never send keys in chat or commit them. Checkout hosted integration needs no public key in client code. |
| Configure test webhook | Same Paystack Test Mode screen → Test Webhook URL | Production origin path is `https://nowww.co.za/api/webhooks/paystack`; use isolated staging origin for staging. Actual HTTPS POST, valid signature and matched test-domain transaction must produce qualified receipt and HTTP 200. A saved URL alone fails this gate. |
| Callback | Same screen → Test Callback URL | `https://nowww.co.za/checkout/success?provider=paystack` for that origin. Code also supplies per-transaction callback from `NEXT_PUBLIC_APP_URL`. Redirect may work while settlement has failed; verify backend state. |
| Configure deployment | https://vercel.com/om3gaholdings-projects/nowww-enterprise/settings/environment-variables | `PAYMENT_PROVIDER=paystack`, `PAYSTACK_SECRET_KEY=<actual sk_test key>`, `PAYSTACK_LIVE_ENABLED=false`, `PAYSTACK_TRANSFERS_ENABLED=false`, `NEXT_PUBLIC_APP_URL=<exact HTTPS environment origin>`. Keep secret server-only and preview branch scoped. A fresh deployment is required after changes. |
| Isolate database / record deployed version | Vercel project deployment + staging database console | Staging must use separately authorised synthetic-role data and isolated DB, apply reviewed additive migrations, record exact deployment SHA and backup/restore evidence. Do not give preview production DB merely to make it build. |
| Confirm commercial permission | Paystack Dashboard → business activation/compliance and settlement settings; provider support if needed | Obtain provider approval for the actual marketplace/platform funds flow, settlement beneficiary and refund responsibility. Submitted compliance is not approval. Record redacted approval, fee terms, payout schedule and bank beneficiary evidence. |
| Authorise live cutover later | Only after sandbox dress rehearsal, release approval and account capability checks | Select live dashboard values, live webhook and sk_live key; enable live flag only after explicit approval. Test-mode proof must not clear live-mode gate. No real card, refund, customer message or provider transfer is authorised by this file. |

Vercel connector access was previously denied with HTTP 403. Account UI access/current project scope must be independently confirmed; this report makes no claim of environment mutation, deployment or readable secrets.

## Required sandbox evidence

1. Approved exact deployed candidate and migration status; synthetic customer/merchant/General/admin accounts with isolated authenticated sessions and approved staging merchant data.
2. Customer reviews current price/stock/address/fees, explicitly approves signed quote, retries once and receives one durable booking/reservation.
3. Hosted Paystack test checkout succeeds through the actual provider; record redacted reference, test domain, amount/currency and request correlation. Use provider official test instruments, never a live card.
4. Provider delivers signed `charge.success`; backend re-verifies the same reference, advances one order, posts one balanced ledger and records qualified test-mode receipt. Preserve actual webhook/transaction logs securely and redact all personal/card/token fields.
5. Customer status reflects backend facts; merchant accepts/prepares; assigned approved General collects and confirms handover; completed order is visible to customer/admin.
6. Finance compares quote, immutable lines, attempt, verified transaction, payment event, ledger, operational order and redacted provider export. Capture charged amount separately from platform credit, provider fees, merchant amount and driver amount.
7. Repeat duplicate submit/webhook, signature forgery, other customer reference, insufficient stock, failed/abandoned payment, connectivity interruption, payment after cancellation, pending/failed/full/partial refund and recovery. Provider-supported sandbox behavior must be documented; simulate unsupported branches only as engineering regression evidence.
8. Review actual fee/settlement/bank reconciliation and authorised operational payment separately before TRL 7 demonstration. No amount of fixture passing substitutes for real merchant delivery or authorised payment evidence.

`npm run smoke:payment` refuses live keys but creates an uncompleted transaction at Paystack. It does not create a NOWWW booking, complete payment, deliver a webhook, fulfil an order or prove TRL. Run only in an authorised environment with test credentials. `npm run pilot:preflight` and `npm run demo:acceptance` are read-only evidence checks, not launch permission.

## Unresolved payments / release blockers

| ID | Severity | Owner | Remediation | Evidence to clear |
|---|---|---|---|---|
| PAY-EXT-01 | P0 | Founder + payments | Confirm correct deployment access and secure test key configuration; no secret disclosure | Scoped project access, exact SHA/origin, successful authorised provider initialize/verify without key leakage |
| PAY-EXT-02 | P0 | Payments + independent QA | Complete actual sandbox order and provider webhook on that deployed candidate | Matched mode/amount/reference signed delivery, durable one-payment/one-order, balanced ledger and redacted provider proof |
| PAY-EXT-03 | P0 | Merchant/dispatch/finance | Complete paid-order merchant/driver operational dress rehearsal | Order completed with real handover, role-isolation checks, notifications, finance reconciliation |
| PAY-REG-04 | P1 | QA + database | Validate new conditional persisted-proof/replay changes on real PG and clean CI | Candidate tests, migration/schema agreement, concurrent attempt/refund/event collision results |
| PAY-REC-05 | P1 | SRE + finance | Rehearse lost webhook, pending refund, ledger/fanout failure and manual exception processing | Provider retry/recovery logs, resolved queue, unchanged money invariants and operator evidence |
| PAY-COM-06 | P0 for live | Founder + pilot finance | Provider approval for actual operating model, fee/bank/settlement/refund responsibilities and live release approval | Redacted account capability/terms and approved live-cutover record; then authorised actual pilot settlement |

No current evidence establishes **TRL 6 VERIFIED**, **GO — PILOT READY** or **TRL 7 DEMONSTRATED** for the complete solution. Source regression fixes increase readiness; the missing integrated and operational proof remains explicit.

## Primary provider references checked 9 October 2026

- https://paystack.com/docs/api/transaction/ — initialize, verify and unique reference contracts.
- https://paystack.com/docs/payments/verify-payments/ — provider success/pending/failed/abandoned/reversed states.
- https://paystack.com/docs/payments/webhooks/ — HMAC-SHA512, retry and acknowledgement contract.
- https://paystack.com/docs/api/refund/ — create/fetch refunds and integer currency subunits.
- https://paystack.com/docs/payments/accept-payments/ — server-only secret and hosted checkout.

These references establish interface contracts, not that this project's account, keys or payment methods are enabled.

## Final candidate engineering verification — 9 October 2026

Source candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5). [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully; actual job logs were retrieved. Web job 113764692958 passed typecheck, build and 1,458 unit/regression tests (0 failed, 0 skipped); lint had 0 errors and 3 existing navigation warnings. Database job 113764693080 passed 56 disposable-PostgreSQL integration tests, including all five new payment race/crash/refund cases, plus 217 database/policy/onboarding/lifecycle/rate-limit checks. Fresh 34-migration replay and base 33→34 upgrade agreed with the schema. Mobile job 113764693232 passed typecheck and 18/18 Expo web screen probes.

These results supersede pending new-candidate CI/database/mobile statements above. Targeted counts overlap the full suite and must not be added to it. Provider responses remain synthetic in database tests; mobile screen probes are not physical Android/iOS commerce. The candidate is published on PR #34 and is unmerged; its production deployment SHA, external credentials, actual authorised merchant data, provider transaction, physical fulfilment, monitoring/restore and staffed operation remain unverified. Verdict remains **NO-GO — BLOCKERS REMAIN**. No TRL certification or live financial authorisation follows from these checks.

