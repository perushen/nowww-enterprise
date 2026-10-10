# NOWWW TRL 6 evidence dossier

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Assessment date: 9 October 2026. Status: **TRL 6 NOT VERIFIED**. Release verdict: **NO-GO — BLOCKERS REMAIN**. This is an engineering evidence baseline and a completion contract; no independent certification is asserted.

## Evidence boundary

An integrated prototype must demonstrate its intended functions in a relevant, realistic environment before the project's TRL 6 verification criteria can be marked complete. Passing unit tests, local database fixtures, provider configuration screenshots or a deployed landing page is insufficient. TRL 7 additionally requires representative operational evidence with authorised live payment and actual merchant/driver/customer participation. Keep `TRL 6 VERIFIED`, `TRL 7 PILOT READY` and `TRL 7 DEMONSTRATED` separate; none has been established by this audit.

Verified engineering source: `17ba490701e0ff8b1617c0ab15354fd032395a93`, [CI run 37890649120](https://github.com/perushen/nowww-enterprise/actions/runs/37890649120), completed 2026-10-09 05:55:07 UTC. The independently retrieved logs show 1,401 unit tests, 51 database integration tests and 217 additional database/policy/lifecycle/rate-limit checks passed. Fresh and base-upgrade migration paths match the schema; mobile bundle/screen smoke passed. See `NOWWW_TEST_REPORT.md` for exact job references and limitations. This CI is source evidence, not deployment or provider evidence.

Final independently inspected engineering increment: source **`58c2705c5c30a460b2e449a36577d5e5dd2abed5`**, [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286), successfully completed 2026-10-09 09:53:08 UTC. Actual logs confirm **1,458 unit/regression tests and 56 PostgreSQL integration tests passed, 0 failed, 0 skipped**, plus all 217 additional database checks. The five new crash/race/refund/receipt-binding cases passed. Fresh 34-migration replay and 33 → 34 base upgrade match the schema. Web typecheck/build succeeded, lint has 0 errors/3 existing warnings; mobile typecheck/bundle and 18/18 screen smoke succeeded. CI used the associated synthetic PR merge snapshot against base main; this is not a production merge/deployment.

The coordinating engineer's local source checks agreed (1,458 tests, 18.513 seconds); targeted Noah179 and finite/fresh-health47 subsets overlap that total. Six actual localhost built-Next HTTP probes demonstrated middleware origin/auth/preflight boundaries without real accounts or provider/database credentials. Neither those probes nor clean CI supplies missing staged payment, merchant, physical fulfilment, exploitable advisory disposition, performance, restore or staffing proof. Current independent verdict remains NO-GO.

## TRL 6 exit matrix

| Criterion | Classification | Evidence now | Required completion evidence |
| --- | --- | --- | --- |
| Versioned, deployed relevant-environment prototype | BLOCKED | GitHub candidate/version available; deployment access not established by QA | Independently read deployment SHA/configuration and migrated isolated environment |
| Architecture and domain boundaries | PARTIAL | Existing source/domain docs; current root architecture audit | Review exact deployed architecture, data flows, tenancy and external dependencies |
| Verified merchant catalogue/coverage | BLOCKED | Code guards and synthetic tests | Merchant authorisation, current product IDs/pack sizes/prices/stock, delivery terms and dietary evidence |
| Authenticated complete acceptance journey | NOT TESTED | Synthetic domain chains and surface smoke | Customer → quote/cart approval → actual provider sandbox receipt → merchant preparation → driver collection → delivery proof → admin reconciliation |
| Payment sandbox verification | BLOCKED | Unit/contract handlers; provider key configuration alone insufficient | Hosted checkout completed; signed receipt on same order/current mode; amount match; reconciled ledger and failure/retry/refund evidence |
| Independent security assessment | PARTIAL | Regression suite and local RLS checks | Current exploitable finding assessment; remote role/storage/tenant checks; critical/high remediation or explicit documented compensating control |
| Realistic pilot performance | MISSING | Atomic concurrency unit/database assertions | Defined workload, measured latency/error/cost and contention against staged candidate; no invented load figures |
| Failure handling and recovery | PARTIAL | Local transactional failure/replay tests | Deployed external failures, queued retries, stock release and payment reconciliation; tested support escalation |
| Backup restore and application rollback | NOT TESTED | Deliberate append-only migration/upgrade controls | Actual isolated restore with integrity checks, RPO/RTO measured and rollback rehearsal |
| Monitoring and background cadence | PARTIAL | Health/heartbeat, redacted logs and workers implemented | Consecutive scheduled runs, healthy backlog, fault alert and named accountable response owner |
| Merchant/driver/support staffing | BLOCKED | Portal functionality under engineering tests | Approved operational actors, training, service hours/zone, SOP and independent dress rehearsal |
| Enhanced Noah voice/languages/research/WhatsApp | PARTIAL | Specific deterministic parser/channel tests | Real provider/device/native-speaker evidence for every advertised mandatory capability; scoped deferrals explicitly recorded |
| Limitations and risk register | PARTIAL | Audit/gap/implementation documents | Candidate-specific reviewed dossier, named owners and no unresolved release blockers |

## Scope and pilot progression

The new master directive permits a first-merchant core web pilot while enhanced WhatsApp, voice and multilingual refinement remain deferred unless explicitly designated mandatory. An independent scope decision must name those deferrals and preserve truthful product claims. `docs/DEMO_EVIDENCE_TEMPLATE.json` validates **full-section-17** including enhanced channels; `docs/DEMO_WEB_PILOT_TEMPLATE.json` is the explicit one-merchant, typed-English web profile. The validator requires all exclusions and a current reviewed `pilot_scope_approval` artifact for the narrower profile and retains core commerce, rejection/refund, delivery exception, backup, security, performance and operating proof. Source/unit validation does not prove that founder scope approval or any artifact exists. Do not claim full Noah completion from a narrower rehearsal.

For the first merchant, collect the master directive's 18-step acceptance evidence, failure matrix, security, restore, performance and operating staff proof. A scope-specific first-merchant readiness record must still include core authenticated commerce, real approved inventory, signed sandbox payment, fulfilment, dispatch/delivery, correct ledger reconciliation and recovery. External WhatsApp approval alone may be recorded as a deferral when web is the approved pilot scope; missing core payment/merchant/driver evidence cannot be deferred away.

## Evidence custody

Keep redacted artifacts in a private restricted evidence bundle outside git. Each artifact has candidate SHA, environment origin, capture timestamp, named/pseudonymous accountable owner and independent reviewer, local relative artifact path, SHA-256 and expected/actual result. No credentials, customer addresses, raw provider exports, phone numbers, identity documents or unconsented recordings enter GitHub. Link the redacted index in `NOWWW_TRL7_EVIDENCE_REGISTER.md`; distinguish engineering fixtures, relevant-environment sandbox rehearsal and authorised operational live activity.

Use `docs/END_TO_END_DEMO.md` and the existing evidence validator for full Noah scope. The validator reads current health and local artifact integrity only. It cannot authenticate a provider record or verify reviewer independence; a human auditor compares original restricted provider/merchant records with the supplied redacted trace.

## Completion gate

Mark **TRL 6 VERIFIED** only after all applicable relevant-environment criteria have current reproducible evidence, the complete lifecycle and negative cases pass, the independent reviewer approves the evidence, and remaining limitations are explicitly scoped. Mark **TRL 7 PILOT READY** only after the additional live-account, operating staff, support/monitoring, commercial and release-authorisation gates clear. Mark **TRL 7 DEMONSTRATED** only after representative actual operation is captured and independently assessed. An approved live charge or customer message requires explicit founder/customer authorisation; this dossier grants neither.

