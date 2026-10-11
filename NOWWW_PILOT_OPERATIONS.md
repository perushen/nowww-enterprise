# NOWWW first-merchant pilot operating model

> **Pilot scope update — 11 October 2026:** Halal certification is not a general FreshStop/Food Lover’s pilot or demo gate. Certified halal commerce is DEFERRED until an approved halal butcher is onboarded. The default demonstration is a mutton curry for eight without a halal claim. Earlier requirements for general certification are superseded; evidence remains required for any explicitly requested dietary claim, or Noah must report it as unavailable. Merchant consent, current stock/prices, payment, fulfilment and release evidence remain mandatory. See [scope and acceptance rules](docs/pilot/HALAL_SCOPE_DEFERRAL.md).

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Reviewed 9 October 2026. Verdict: **NO-GO — operational evidence and owners remain outstanding.** This is a candidate operating model based on inspected source, not a completed rehearsal or an executed merchant agreement. Preserve the existing brand, copy and approved interface. Use `NOWWW_GAP_REGISTER.md` and `NOWWW_TRL7_EVIDENCE_REGISTER.md` as the release decision registers.

## Scope and responsibilities

Start with one consenting merchant, one staffed delivery area, a customer session, an approved General, support and finance. FreshStop Umkomaas is an intended candidate in prior instructions, not an established partner. Do not convert a proposal listing into an operational merchant, publish its prices as verified, or invite customers without the founder's explicit business approval and the merchant's permission.

| Responsibility | Required assignment | Current evidence |
| --- | --- | --- |
| Pilot accountable owner | Founder-approved person who can stop ordering | NOT ASSIGNED in available evidence |
| Merchant owner and cover | Consenting account holder plus an agreed backup contact | NOT VERIFIED; existing source supports one owner account per vendor |
| General and cover | Approved driver, approved vehicle, suitable insurance/terms, working handset | NOT VERIFIED |
| Support lead and cover | Human monitoring support and order exceptions during service hours | NOT ASSIGNED |
| Finance reconciler | Person who checks provider receipts, ledger, refunds and settlements daily | NOT ASSIGNED |
| Incident/release operator | Restricted admin session, recovery procedure, authority to suspend a merchant | NOT VERIFIED operationally |
| Independent reviewer | Person who witnesses acceptance and reviews redacted source evidence | NOT ASSIGNED |

Names, contacts, IDs and agreements belong in the restricted pilot register, not in git. Merchant staff membership and a least-privilege operator role are absent from the inspected `Role`/`Vendor` model. The existing application roles are USER, VENDOR, DRIVER and ADMIN. Do not share the merchant owner's password between staff. A single named owner may run the first merchant pilot; additional staff roles require separate access work or an explicitly reduced scope decision.

## What the source implements

| Operation | Existing surface or service | Evidence boundary |
| --- | --- | --- |
| Merchant onboarding/documents | `/onboard/merchant`, `/merchant/documents`, `/admin/approvals` | Implementation inspected; real merchant agreement, approval and storage/device round trip unproven |
| Catalogue | `/merchant`, product add/update, CSV import, image upload, price confirmation | Merchant-confirmed data required; example/proposal catalogue is not authority |
| Counted stock | `PATCH /api/vendors/products/stock`, `lib/inventory.ts` | API exists with ownership, optimistic count and reservations; no stock/pack editing controls found on the merchant page |
| Product evidence | Admin product-evidence endpoint | Dietary and pack sources must be current and reviewed; halal cannot be inferred from a name |
| Paid merchant order | `/api/vendors/me`, `/api/vendors/orders/ack` | Merchant tenant-scoped; portal polls every four seconds while open; paid orders appear first |
| Accept/prepare/ready | `prepare` then `ready` acknowledgement | Payment must be authoritative PAID; cancelled/completed states are refused |
| Reject before acceptance | Candidate acknowledgement action `reject` plus written reason | Backend cancellation/refund intent and notification outbox commit together; regression fixtures are not a provider refund proof. No new frontend action is approved or present |
| Rejection after acceptance | Merchant/customer support thread and `/support`; operator cancellation endpoint | Human decision required; do not silently alter paid order lines or promise a substitution without customer agreement |
| Delivery | `/driver`, `/api/drivers/jobs`, `lib/dispatch-offers.ts` | Radius-based timed offers and eligible job feed; operational GPS/push verification still required |
| Pickup/delivery proof | General start/arrive/complete actions | GPS within 500 m and handover code checks; wrong codes limited; source is not a witnessed physical handover |
| Collection | `/api/agent/collected` | Customer confirms only after READY/ARRIVED and PAID; no driver involved |
| Customer support | `/support`, `/api/support`, `/admin/support` | Scoped cases and internal operator notes; an inbox entry does not prove a staffed response |
| Financial control | `/admin/payments`, `/admin/payouts`, `/admin/audit` | Provider mode-specific receipts, balanced ledger, actual payout proof and daily review required |

The merchant page does not currently expose ordinary counted-stock/pack maintenance, trading-hours or per-merchant service-zone settings. These remain capability gaps. No stock count should be replaced by a fabricated value to make a rehearsal pass. A temporary owner-operated catalogue procedure must use an approved tool and reviewed count; a pilot requiring developer assistance for routine stock changes does not satisfy the stated independent-operations gate.

## Dispatch strategy actually implemented

The source implements **automatic radius-based offers with General acceptance and human exception supervision**, not manual dispatch and not autonomous fleet optimisation. Merchant readiness sets `dispatchReady`; eligible Generals receive a job-available notification and can see the open job feed. `lib/recovery.ts` opens/widens timed offer waves, expires offers and cancels an exhausted dispatch request with refund follow-up. Release before pickup restarts a window and opens a new wave immediately. No operator manual-assignment route was found.

Source defaults in `lib/pilot-config.ts`: 45-second offers, five offers per wave, 15 km initial radius, 25 km maximum radius, 90-second fresh GPS, at most 200 m reported GPS uncertainty, 10-minute dispatch budget and 10-minute merchant response window. These are implementation defaults, **not approved service promises**. Runtime values and actual road/service area must be checked. The first paid order is not ready to dispatch before the merchant marks it READY.

Recovery cadence directly controls operational performance. A five-minute worker interval cannot guarantee a new 45-second wave immediately after every expiry. The driver feed may allow eligible claims when all live offers lapse. Rehearse this behaviour and approve the actual service target; do not promise instant dispatch or buy a faster scheduler without approval. Three healthy worker runs and actual locked-screen notification delivery are minimum evidence, not merely an enabled scheduler checkbox.

## Pre-opening checklist

1. Record exact deployed SHA, environment, database migration state and actual provider mode. Use isolated staging data for fixtures. Run backup/restore and rollback rehearsal before release.
2. Obtain merchant agreement, pickup pin verified at its real entrance, service area, trading/service hours, lead times, refund/substitution terms and named owner/cover. A proposal must remain non-bookable until these gates are actually cleared.
3. Load merchant-authorised products with actual IDs, names, prices, pack units, stock policy and evidence. Owner checks every imported price and visible product. Check catalogue closure outside the agreed operating window; trading-hour automation remains missing unless implemented separately.
4. Obtain driver onboarding, location consent, approved vehicle, fresh precise GPS and real device notification proof. Validate the pickup pin and delivery routes physically. No driver receives unrelated customer details.
5. Complete own-account sign-in, expired-session recovery and email round trip. Check admin and merchant document access with the intended accounts, not a local demo identity.
6. Prove Paystack sandbox checkout and a signed matching webhook on the exact candidate. Keep live activation disabled until a separate authorised operational payment rehearsal. Dashboard compliance completion alone is not payment acceptance evidence.
7. Verify recovery, push and, if in scope, WhatsApp worker heartbeats advance on at least three consecutive scheduled runs. Confirm failed queues and refund-review records have a named watcher.
8. Train the merchant, General, support and finance roles; record each doing the workflow unaided. Resolve critical/high exploitable security findings or obtain a documented approved compensating control.

## Ordinary service procedure

At opening, the merchant checks visible products, actual unreserved counts, current prices, pack units and preparation capacity. General signs in, goes online with fresh precise GPS and checks “Visible to dispatch.” Support opens `/admin/operations` and `/admin/support`; finance checks previous-day discrepancies. If any gate is red, do not invite orders.

The customer signs in, requests a grounded Noah basket and reviews missing items/assumptions, current totals and delivery address. A server quote verifies price, counted stock and fulfilment; the customer approves once. Repeated approval must yield the same durable booking and one stock reservation. Hosted checkout success is only pending evidence until server verification confirms the provider receipt, amount, currency and current mode.

Merchant sees a paid order, accepts/prepares, checks contents and marks ready. A pre-acceptance inability to fulfil may use the candidate `reject` API through an authorised client; until an approved interface exists, the ordinary portal workflow is to raise support and have the operator use scoped cancellation. Once preparing/ready/assigned, the merchant asks support to decide cancellation, substitution or return; there is no unapproved paid-cart editing workflow.

General accepts only eligible jobs, reaches the verified pickup, receives the merchant's pickup code physically and starts the trip. At the customer, General marks arrived, obtains the customer's delivery code at the actual handover and completes. The code must not be copied from a driver list or supplied by an operator merely to make a test pass. Collection orders instead require the customer's actual ready-order collection confirmation.

At close, stop accepting new work using the approved operating policy, complete or explicitly hand over every open order, inspect failed notifications/worker health, resolve all money discrepancies and reconcile provider/order/ledger/settlement references. Do not switch a store's proposal flag as an invented “closed” control or assume a product availability flag encodes trading hours.

## Exceptions and recovery

| Situation | Required response | Clearance evidence |
| --- | --- | --- |
| Payment pending/redirect only | Keep pending; inspect matching provider transaction and signed receipt; do not create another order to hide uncertainty | One correct receipt and one durable order/charge |
| Merchant cannot fulfil before acceptance | Scoped rejection/cancellation with reason; existing shared refund reconciliation; no automatic paid-stock restoration | Durable cancellation/refund intent, provider result, correct stock audit |
| Out of stock after preparation | Merchant contacts support and customer; record agreement; no silent substitution or additional charge | Customer decision and revised authorised workflow or refund |
| No General accepts | Inspect fresh GPS and notifications; allow configured recovery; operator contacts participants and watches refund | Timed-wave record, cancellation/receipt, eventual verified refund |
| Wrong/missing handover code | Refuse pickup/completion; rightful merchant/customer can renew after cooldown; support helps identity/handover | Refusal/reissue audit and a genuine verified handover |
| Failed delivery/return after collection | General contacts support; operator keeps the case and reason, decides return/cancellation/refund; manually verify physical returned stock | Case, physical disposition, authorised order/refund/restock records |
| Lost phone or connectivity | Refresh the same assignment/order; retain authoritative state; never repeat a live charge | No duplicate order/charge and successful state recovery |
| Safety report | Show actual emergency guidance and escalate to named support lead; platform support is not emergency dispatch | Case, acknowledged response and documented outcome |
| Refund uncertain | Keep PAID/refund-follow-up status until authoritative confirmation; recovery reconciles the same request | Matching full refund, ledger reversal, provider evidence |
| Settlement/payout mismatch | Finance stops further payouts for that payable, checks original charge and in-flight reference | Balanced payable, provider/bank evidence, no double payout |

Failed-delivery/return workflow is currently support/operator managed; dedicated driver exception states/UI and returned-stock workflow are not implemented. Paid cancellation does not prove goods are physically back on a shelf. Counted-stock restoration must be an explicit observed decision; unpaid holds expire through recovery. Separate this from financial refunds and record both outcomes.

## Training, service targets and approval

Each person must rehearse sign-in, own-role isolation, one successful order, one rejected/failed order, notifications with screen locked, session loss, codes, support and financial follow-up. Finance must reconcile a known correct case and detect a deliberately inconsistent synthetic case. Operator rehearses worker failure, refund uncertainty and backup restoration. Do not put personal data or provider secrets in recordings or git.

Proposed pilot targets for founder/merchant approval: support monitors continuously during the stated window; critical safety/payment alerts acknowledged within five minutes; merchant acceptance within the configured response window; any unexplained financial discrepancy stops further affected payouts and is reviewed the same day; customer/merchant delays are disclosed. These are proposed operating targets and must be measured in rehearsal. Exact delivery SLA, opening hours, staff cover, support escalation contact, settlement timetable and commercial tariffs are **BLOCKED pending accountable owner decisions**.

The rehearsal in `NOWWW_TRL7_PILOT_PLAN.md` must pass before accepting live customers. A static guide, fixtures, successful build or an admin action does not establish merchant independence, provider settlement, notification delivery or TRL maturity.

## Final candidate engineering verification — 9 October 2026

Source candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5). [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully; actual job logs were retrieved. Web job 113764692958 passed typecheck, build and 1,458 unit/regression tests (0 failed, 0 skipped); lint had 0 errors and 3 existing navigation warnings. Database job 113764693080 passed 56 disposable-PostgreSQL integration tests, including all five new payment race/crash/refund cases, plus 217 database/policy/onboarding/lifecycle/rate-limit checks. Fresh 34-migration replay and base 33→34 upgrade agreed with the schema. Mobile job 113764693232 passed typecheck and 18/18 Expo web screen probes.

These results supersede pending new-candidate CI/database/mobile statements above. Targeted counts overlap the full suite and must not be added to it. Provider responses remain synthetic in database tests; mobile screen probes are not physical Android/iOS commerce. The candidate is published on PR #34 and is unmerged; its production deployment SHA, external credentials, actual authorised merchant data, provider transaction, physical fulfilment, monitoring/restore and staffed operation remain unverified. Verdict remains **NO-GO — BLOCKERS REMAIN**. No TRL certification or live financial authorisation follows from these checks.

