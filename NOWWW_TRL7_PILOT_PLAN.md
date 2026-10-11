# NOWWW TRL 7 pilot demonstration plan

> **Pilot scope update — 11 October 2026:** Halal certification is not a general FreshStop/Food Lover’s pilot or demo gate. Certified halal commerce is DEFERRED until an approved halal butcher is onboarded. The default demonstration is a mutton curry for eight without a halal claim. Earlier requirements for general certification are superseded; evidence remains required for any explicitly requested dietary claim, or Noah must report it as unavailable. Merchant consent, current stock/prices, payment, fulfilment and release evidence remain mandatory. See [scope and acceptance rules](docs/pilot/HALAL_SCOPE_DEFERRAL.md).

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

9 October 2026. Status: **NOT RUN / NO-GO — BLOCKERS REMAIN.** This plan schedules no automation, creates no account, sends no messages, authorises no live charge and deploys nothing. It provides a protocol for an approved operational demonstration after the candidate passes its technical and operational gates.

## Objective and assessed scope

Demonstrate one real merchant's commerce lifecycle: customer sign-in → Noah grounded basket → approved quote → verified provider payment → merchant preparation → General collection/delivery → customer confirmation → financial reconciliation/support. Start with one merchant and a bounded service area. Expansion to three merchants/three Generals follows measured first-merchant success; do not confuse the earlier 3+3 aspiration with available staffing.

Keep **TRL 6 VERIFIED**, **TRL 7 PILOT READY**, and **TRL 7 DEMONSTRATED** separate. Integrated relevant-environment acceptance may support TRL 6 assessment. Operational customer/merchant/payment/fulfilment evidence is required for TRL 7 demonstration. No software test result certifies a TRL. The independent assessor evaluates actual scope and representative conditions.

The master scope includes delivery; customer collection alone does not clear that gate. Voice, isiZulu/Afrikaans/English and WhatsApp parity remain named capabilities with separate acceptance. A web-first pilot may proceed only under an explicit documented reduced scope decision if enhanced channels are excluded; no “complete Section 17” claim follows from that decision.

## Blocking prerequisites

| Gate | Required remediation | Evidence required |
| --- | --- | --- |
| Deployment match | Obtain project access, stage the reviewed candidate, apply rehearsed migrations to isolated staging | Exact deployed/candidate SHA match, migration report, origin |
| Real catalogue | Consenting merchant provides actual prices, pack units, stock contract, coverage and dietary sources | Reviewed redacted source records and catalogue IDs |
| Payment sandbox | Configure actual Paystack test credential and webhook on correct origin; complete authorised test checkout | Matching signed receipt/order/amount/mode and reconciliation |
| Routine merchant operation | Close stock/pack maintenance, opening/service policy and reject/support usability gaps | Merchant performs ordinary work without developer intervention |
| Staffed operation | Name merchant, General, customer participants, support, finance, incident owner and cover | Restricted roster, training results, service window |
| Delivery device and recovery | Fresh GPS, real locked-screen alerts, codes, scheduled workers, failure handling | Consented device recordings, heartbeat sequence, pickup/delivery audit |
| Security/reliability | Independent high/critical finding disposition; restored backup and rollback; representative performance | Signed review, redacted reports and restore/rollback artifacts |
| Live commercial authorisation | Obtain actual provider activation, merchant agreement, commercial terms and founder approval | Restricted approvals, provider current-mode capability |

Available source is not confirmation of any external prerequisite. Merchant proposal status, production database contents and live payment approval must be checked from authorised current records. Never use a seeded fixture to establish a partnership or replace an unresolved dietary source.

## Rehearsal phases

### A. Isolated engineering rehearsal

Use guarded disposable fixtures; run unit, integration, contract and access-control suites with the exact SHA. Validate last-unit concurrency, stale quotes, duplicate confirmation, wrong tenant, refund uncertainty and dispatch release. `npm run e2e` currently checks public surfaces and refusals; its own source explicitly excludes payment/dispatch/handover. Record it as smoke coverage, not the full 18-step journey.

### B. TRL 6 candidate dress rehearsal

Use the exact staged candidate, actual authorised merchant catalogue, provider sandbox, representative customer/merchant/driver devices and separate authenticated sessions. A General may rehearse the route physically with consent, while payments remain sandbox. Obtain recording/data consent; retain redacted evidence outside git. A facilitator records behaviour and avoids solving ordinary usability problems for participants. Support can intervene for safety and financial correctness, and records every intervention as a result.

| Step | Participant/action | Required observation |
| --- | --- | --- |
| 1 | Customer signs in on the representative device | Email arrives, link works, own account and expired-session recovery |
| 2 | Customer requests the mutton curry for eight | Truthful assumptions, constraints and missing items |
| 3 | Noah selects merchant products | Actual authorised IDs, current prices, pack coverage, reviewed dietary evidence |
| 4 | Customer reviews cart and address | Editable items, disclosed fees and coverage |
| 5 | Backend validates quote | Current inventory/price/service rule; stale edits refused |
| 6 | Customer explicitly approves and pays in sandbox | One booking/reservation, provider hosted checkout, no real charge |
| 7 | Provider sends webhook | Real signed provider event, matching amount/currency/mode/reference |
| 8 | Backend marks paid | No payment success from redirect or frontend alone |
| 9 | Merchant receives and accepts | Own-order notification, independent preparation workflow |
| 10 | Stock remains consistent | One reservation; no negative count; declared untracked policy if applicable |
| 11 | Merchant marks ready | Customer informed; dispatch opens only now |
| 12 | General accepts eligible job | Fresh GPS, timed offers/feed; no unrelated customer data |
| 13 | General collects | Real location plus merchant pickup code; audit retained |
| 14 | Customer gets progress | Real device notifications/tracking; no invented ETA |
| 15 | General hands over with proof | Destination location and customer's actual code |
| 16 | Completed state | Consistent customer/merchant/General/backend views |
| 17 | Operator reviews | Full audit, exceptions and correct operational record |
| 18 | Finance reconciles | Provider amount, immutable lines, balanced ledger, correct pending/settled amounts |

Record success and failure cases separately: failed/pending payment, stale stock, wrong dietary evidence, concurrent last unit, merchant pre-acceptance rejection, already-preparing cancellation, duplicate/late webhook, lost connectivity, wrong/reissued code, no General, General release, failed delivery/return, delayed refund, abandoned push, wrong-account access and worker outage. Actual provider tests must be distinguished from locally generated signed fixtures. Never expose a handover code, access token, card data or full customer address in a public evidence bundle.

### C. Authorised operational canary

Only after A/B gates, operational staffing, merchant agreement, provider activation and explicit founder approval: perform an approved live transaction with consenting participants, actual merchant goods, an actual delivery and measured support/finance review. The person authorising the payment enters the payment details and approves the amount. Account activation or a secret key does not grant general permission to spend money.

The agreed canary should run inside the merchant's normal service conditions with the real operator/General. Do not arrange a hidden developer to push states, fabricate delivery codes or manually mark PAID. If one of those is necessary, record NO-GO, preserve evidence and repair the cause before repeating. A safely supervised canary is still meaningful only if the actual operational workflow and intended failure handling are represented.

### D. Measured first-merchant pilot

Proposed planning window: five staffed operating days after approved canary, extend if workload is insufficient. This is a planning suggestion, not a fixed date or TRL threshold. Agree representative demand and expected order count with the merchant and assessor before launch; no arbitrary sample size proves general scalability. Include different basket sizes, budgets, device/connectivity conditions and delivery addresses inside the actual approved zone.

Review daily; expand only after the assessor reviews evidence and known risks. Keep real refunds/merchant rejection exceptions in the record if they occur. Do not create unsafe situations to satisfy a metric. Controlled fault injection stays in staging; operational incidents are observed and safely handled.

## Measurements and evidence

Measure request-to-actionable-cart latency, corrections/clarifications, catalogue/constraint accuracy, checkout attempts/completions, provider confirmation latency, merchant acceptance/preparation, dispatch acceptance and pickup/delivery time, worker/notification failures, support acknowledgement/resolution, refund outcomes and reconciliation discrepancies. Capture honest denominators and distinguish unanswered/unpaid/abandoned orders. Show percentile latency only with the actual sample count and disclose small-sample limits.

Record each gate with candidate SHA, deployed SHA, origin, current provider mode, pseudonymous actor/reviewer, timestamp, order/quote/receipt references, redacted artifact path and SHA-256. Use the existing `docs/DEMO_EVIDENCE_TEMPLATE.json` and `npm run demo:acceptance -- <private-manifest> <origin>`; exit zero means evidence completeness requiring human review, not release approval. Artefact hashes detect modifications and do not establish authentic provider exports.

Place operational personal data and provider/bank exports in a restricted evidence store; commit only redacted reports and artifact references. The same charge, immutable order lines and completed delivery must reconcile; mixing evidence from different SHAs/environments/orders does not prove an end-to-end journey.

## Stop rules, sign-off and expansion

Stop taking new affected orders if a charge lacks authoritative payment evidence, tenant data leaks, counted stock oversells, completion bypasses actual handover, financial ledger is inconsistent, a critical/high exploitable finding is unresolved, support is unavailable, drivers are unreachable or recovery/notification failures breach approved service targets. Preserve state and audit; escalate to the named incident owner. Do not repeatedly submit provider calls to manufacture proof.

GO requires all mandatory journey and failure checks, independent security/operations review, actual roster/training, monitoring and recovery evidence. NO-GO must name each issue, exact remediation and evidence needed. A successful canary alone does not demonstrate readiness for thousands of merchants or all regions. Expansion needs reviewed operational performance and cleared first-merchant issues, then controlled addition of merchants/Generals/zones. TRL 7 DEMONSTRATED remains unassigned until an independent reviewer accepts representative real-world evidence.

## Final candidate engineering verification — 9 October 2026

Source candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5). [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully; actual job logs were retrieved. Web job 113764692958 passed typecheck, build and 1,458 unit/regression tests (0 failed, 0 skipped); lint had 0 errors and 3 existing navigation warnings. Database job 113764693080 passed 56 disposable-PostgreSQL integration tests, including all five new payment race/crash/refund cases, plus 217 database/policy/onboarding/lifecycle/rate-limit checks. Fresh 34-migration replay and base 33→34 upgrade agreed with the schema. Mobile job 113764693232 passed typecheck and 18/18 Expo web screen probes.

These results supersede pending new-candidate CI/database/mobile statements above. Targeted counts overlap the full suite and must not be added to it. Provider responses remain synthetic in database tests; mobile screen probes are not physical Android/iOS commerce. The candidate is published on PR #34 and is unmerged; its production deployment SHA, external credentials, actual authorised merchant data, provider transaction, physical fulfilment, monitoring/restore and staffed operation remain unverified. Verdict remains **NO-GO — BLOCKERS REMAIN**. No TRL certification or live financial authorisation follows from these checks.

