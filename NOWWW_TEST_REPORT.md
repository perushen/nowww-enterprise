# NOWWW test report

## Isolated Preview runtime and access — 11 October 2026

This section supersedes earlier Vercel-access/configuration entries only. **NO-GO — BLOCKERS REMAIN.** Detailed Vercel project/deployment/domain/settings reads now succeed for the correct nowww-enterprise project. The previously built af343 Preview was READY but its actual protected health at 06:41:34Z had db=down and BLOCKED. Twelve branch-scoped Preview settings were created and read back, including separate quote/worker secrets and the reviewed public provider CA; no Production setting/credential was copied, decrypted or changed.

Runtime safeguards reject foreign Preview database/auth targets, accept an optional original staging password without manual encoding, retain strict CA/hostname checks through explicit pg fields, and cover browser/bearer/storage clients. Health no longer reports configuration-clean when its database or hosted auth is unavailable, and includes valid platform commit provenance. Root: **84 focused tests passed**, zero failures/skips; scoped strict TypeScript with actual Next globals and ESLint passed. Independent final review: **59 focused tests passed**, no bounded publication blocker. New full-source CI and updated hosted Preview verification are pending at this commit; prior af343 CI success is not attributed to these changes.

Hosted database authentication/schema, auth callback/email delivery, authorised merchant catalogue/stock/fulfilment, signed sandbox payment/reconciliation, delivery/failure/restore drills, staffing and real-world pilot evidence remain unverified. Paystack account verification remains pending; no payment-provider code change, hosted migration, worker call, customer message, live charge, real-business activation or production merge/deployment occurred. TRL6 VERIFIED, TRL7 PILOT READY and TRL7 DEMONSTRATED remain unestablished. Exact private inputs and next sequence: [isolated Preview setup](docs/pilot/ISOLATED_PREVIEW_SETUP.md). [Structured evidence](docs/evidence/20261011-preview-runtime.json).


## Worker hardening and CI correction — 11 October 2026

The two-merchant source 93bbe157be99b1f14c57744d9f5abe3e22b37333 failed [CI38083703121](https://github.com/perushen/nowww-enterprise/actions/runs/38083703121): database and mobile passed, but web typecheck rejected test configuration objects typed as NodeJS.ProcessEnv after Next.js added required NODE_ENV. The helper now accepts a readonly string-value configuration map, retaining runtime checks. Scoped strict verification explicitly includes the actual Next.js global declarations, rather than assuming the previous partial check represents full CI.

The existing scheduled runner now validates a public HTTPS origin before sending its credential, rejects header newlines, suppresses private provider bodies, cleans temporary responses and continues other workers after failure. Default channels remain recovery/push/WhatsApp. An explicit repository variable NOWWW_WORKER_CHANNELS=web excludes WhatsApp without claiming it ran. Neither scheduling nor production cron calls were activated. Root ran 58 focused tests, zero failures/skips; actual scoped strict TypeScript, scoped ESLint and Bash syntax passed. New-source full CI must be checked for the exact candidate commit before release.

Fresh read-only production health remains BLOCKED: recovery is stale and push has no recent heartbeat. Browse still shows FreshStop plus CityFuel/Copper Chimney/Engen/KFC; Food Lover's is absent. The 215-item Food Lover's range remains invented proposal illustration, not the branch's verified catalogue. Deployment/import remain unperformed, Paystack account verification remains externally pending and no payment source changed. Existing project/database access and merchant-confirmed data/consent remain required. NO-GO; no TRL6/7 certification. See docs/evidence/20261011-worker-hardening.json.

## Current hosted staging and source verdict — 10 October 2026, 15:26 SAST

**NO-GO — BLOCKERS REMAIN.** Reviewed source `e94e79257a25b62d17cc09d0a7b21aab28a52bf2` passed [CI 38055488819](https://github.com/perushen/nowww-enterprise/actions/runs/38055488819): 1,577 unit tests, 82 actual PostgreSQL tests, 217 additional database checks, 35 fresh migrations / 33→35 upgrade / schema agreement, web typecheck/build and mobile typecheck/18 Expo Web screens. Zero test failures/skips; lint has zero errors and three existing warnings. Synthetic checkout `f660bbdbc50dcbab6dbaeb733af83b85137ed2a4` has the same `fa27d191e4889b4f92642bacc8aee1b6bd518976` tree as source and the verified base/source parents. [Structured evidence](docs/evidence/20261010-staging-tls-ci.json).

GitHub staging DIRECT_URL secret presence is verified without reading its value. Official Supabase CA was independently sourced and saved as staging-only MIGRATION_DB_CA_CERT. Strict TLS remains enabled, including hostname verification. [Hosted read-only run 38055623847](https://github.com/perushen/nowww-enterprise/actions/runs/38055623847) now reaches authentication and reports **database authentication or authorisation rejected**. Certificate validation no longer blocks this connection. Authentication, migration history, schema agreement and hosted commerce remain unverified; no schema deployment was attempted. [Trust source, tests and result](docs/evidence/20261010-staging-tls.md).

**Next required access action:** privately correct DIRECT_URL in the [restricted GitHub staging environment](https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit), using the PostgreSQL password belonging to separate `nowww-staging` project `zrjnxfwehbitqwzerwli`. Session endpoint/user/database are independently configured and already match. URL-encode the password once; retain TLS and port 5432. If unavailable, the founder must manage/reset that staging password in their Supabase dashboard; the agent must not change it or receive it in chat. Re-run candidate-branch staging/status before any isolated migration. No production credentials are copied.

Vercel Preview runtime variables, real merchant catalogue/consent, provider sandbox signed receipt, merchant-to-driver fulfilment/delivery, reconciliation, failure/recovery/security/operations evidence and demo video remain outstanding. TRL6 VERIFIED, TRL7 PILOT READY and TRL7 DEMONSTRATED are not established. Prior dated sections below are historical and superseded where they conflict with this current result.


## Historical candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


## Policy and demo work package — 10 October 2026 SAST

SEC-WORKFLOW-02 replacement is **IMPLEMENTED / CI PENDING**: secret-free dispatch validation, explicit staging/status defaults, exact target confirmation, main-only Production, independently bound session/direct credentials, strict certificate checks, read-only repeatable status with nonzero drift verdict, atomic apply/check/commit and redacted errors. Existing SQL is unchanged. The configured named-policy/grant checks are not a complete predicate/extra-policy or hosted RLS review.

Demo preparation adds private pending capture forms and an 18-step rehearsal/video protocol. It creates no merchant/order/payment, calls no service and leaves evidence unverified. Root verification: **93 targeted tests pass, 0 fail/skip** (46 migration +32 policy +15 demo acceptance/preparation); scoped checks are recorded in the work-package evidence. Seven new actual PostgreSQL policy cases await exact-source CI. No hosted workflow was dispatched.

Preview was freshly inspected on 10 October: **no environment variables added**. Supabase sign-in reached a separate Google authentication destination blocked by automatic approval review; no Supabase staging inspection or credential entry is claimed. Isolated hosted acceptance remains BLOCKED.

Independent residual dependency review found validated tooling paths (ESLint glob, Prisma config/dev/Studio) and no direct residual imports among 446 application/library/component/script sources at source4122. Generated/deployed traces and hosted exposure remain unverified. **9 high/4 moderate package entries remain unresolved**, not accepted risk. [Static review and limits](docs/evidence/20261010-dependency-reachability.json). New work does not certify TRL or approve release. [Rehearsal and footage protocol](NOWWW_DEMO_REHEARSAL.md).

## Dependency follow-up — 10 October 2026 SAST

Updated dependency lock independently reviewed:18 records,27 resolving parent ranges, unchanged direct/root versions. Clean install and46 focused migration tests pass. Full exact-source `340be5e290c662b29434de737e50d03fa22918d7` [CI 38039180066](https://github.com/perushen/nowww-enterprise/actions/runs/38039180066) completed **SUCCESS** at **2026-10-10 08:52:56 UTC / 10:52:56 SAST**: 1,514 unit tests, 71 actual PostgreSQL tests and 217 additional database checks, no failures; fresh35/base33→35/schema agreement; web typecheck/build/lint (0 errors, 3 existing warnings); mobile typecheck and 18/18 Expo Web Chromium screens. Root and independent reviewer retrieved all three job logs and verified synthetic-merge custody. [Exact-source evidence](docs/evidence/20261010-dependency-ci.json). Source792 CI below remains historical evidence for the prior lock. [Dependency evidence](docs/evidence/20261010-dependency-refresh.md).

## Migration follow-up — 10 October 2026 SAST

New local focused suite: **46 passed, 0 failed, 0 skipped**. Scoped strict TypeScript and ESLint completed successfully; partial workspace ESLint reports its missing-pages-directory notice, not a whole-app lint result. Independent reviewer reran the same 46 tests successfully. Workflow YAML parsed; manual-only trigger and secret-free validation job checked. All seven new PostgreSQL cases then executed successfully in [CI 38007829863](https://github.com/perushen/nowww-enterprise/actions/runs/38007829863), completed **2026-10-10 00:13:49 UTC** for source `7920703feaf5b2c7fc67dbe8b35f0e7341b4a21b` through synthetic PR merge `e2ef6f67de98a1ddf0c1aab57c15eb68e39e093c`. Full clean CI: **1,514 unit tests and 71 actual PostgreSQL integration tests passed**, zero failures/skips; 217 additional checks; fresh 35/base33→35/schema agreement; web typecheck/build/lint (0 errors, 3 existing warnings); mobile typecheck and 18/18 Expo Web Chromium screens. Independent review retrieved actual database logs and SHA custody. Local PostgreSQL binaries remain absent; these database results came from real PostgreSQL 16.15 in CI. Hosted migration/rehearsal is unperformed. [Structured evidence](docs/evidence/20261010-migration-ci.json). [Custody, setup and limits](docs/evidence/20261010-migration-safety.md).

## Latest follow-up — 9 October 2026

Source [`f84bc6ac06ee69f4f2cbadb95adfc7823e061466`](https://github.com/perushen/nowww-enterprise/commit/f84bc6ac06ee69f4f2cbadb95adfc7823e061466) adds atomic, append-only merchant/driver approval history. [CI 37966704576](https://github.com/perushen/nowww-enterprise/actions/runs/37966704576) completed successfully at **2026-10-09 17:33:58 UTC**: 1,468 unit tests, 64 actual PostgreSQL integration tests including all eight new history cases, 217 additional database checks, 35-migration fresh replay/base33→35 upgrade/schema agreement, web typecheck/build and mobile typecheck/18 screens. All tests passed without skips; lint retains three existing warnings. Actions tested synthetic PR merge `4e692f8e01577807ec099eaa27cbe3a7359265ac`. This is engineering evidence, not deployment or operational proof. Local current-source unit tests: **1,468 passed, 0 failed, 0 skipped**; typecheck and scoped lint passed. Independent reviewer reran **50 targeted tests**, all passed. No production migration, deployment, message or financial transaction was performed. Detailed custody and limits: [approval history evidence](docs/evidence/20261009-approval-history.md). Release verdict remains **NO-GO**.

Historical engineering baseline: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Assessment date: 9 October 2026. Verdict: **NO-GO — BLOCKERS REMAIN** for release certification. Engineering checks are not an operational demonstration.

## Independently inspected evidence

The QA auditor independently retrieved final GitHub metadata, all three job records and their actual logs for [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286). Source head: **`58c2705c5c30a460b2e449a36577d5e5dd2abed5`**, branch `codex/noah-constraints-2-2`, PR #34. Run conclusion: **success**, completed 2026-10-09 09:53:08 UTC. Actions checked out the associated synthetic PR merge snapshot (`39fdf92…`) against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`; that is CI integration testing, not a production merge/deployment.

| Final clean-CI check | Independently observed result | Job |
| --- | --- | --- |
| Web install/typecheck/build | Successful | [113764692958](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286/job/113764692958) |
| Web lint | 0 errors, 3 existing warnings | Same web job |
| Unit/regression suite | 1,458 passed, 0 failed, 0 skipped | Same web job |
| Real PostgreSQL integration suite | 56 passed, 0 failed, 0 skipped, including all five new payment-accounting cases | [113764693080](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286/job/113764693080) |
| Fresh/base-upgrade migration agreement | 34 fresh migrations match; base 33 → 34 with shared-cart inventory migration, schema agreement | Same database job |
| Domain/RLS/onboarding/lifecycle/rate-limit verifiers | 107 + 42 + 32 + 22 + 14 = 217 checks, all passed | Same database job |
| Mobile typecheck/bundle/screen smoke | Successful; 18/18 screens rendered clean | [113764693232](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286/job/113764693232) |

These results validate source and isolated test environments. They provide no deployed database/provider, physical handset, merchant partnership, backup/restore, realistic load or operating-staff proof.

### Historical starting baseline

The earlier independently retrieved [CI run 37890649120](https://github.com/perushen/nowww-enterprise/actions/runs/37890649120) validated source `17ba490701e0ff8b1617c0ab15354fd032395a93` and completed at 2026-10-09 05:55:07 UTC. It is retained below for the before-change audit and is superseded by the final engineering increment above, not treated as production evidence.

| Check | Observed result | Evidence | Limit |
| --- | --- | --- | --- |
| Web typecheck, lint and build | All successful | Job 113690578562 | Does not prove deployed sessions or external integrations |
| Unit/regression suite | 1,401 passed, 0 failed | Same job, TAP summary | Test seams and synthetic fixtures; many checks inspect source contracts |
| Database integration suite | 51 passed, 0 failed | Job 113690578749 | Actual disposable PostgreSQL 16; provider network is not exercised |
| Fresh migration replay | 34 migrations; schema agreement | Same database job | No production drift, populated-data restore or production DDL timing measured |
| Existing-schema upgrade | Base 33 migrations upgraded with `20261008_shared_cart_inventory` to 34; schema agreement | Same database job | Base-schema fixture upgrade, not a production backup rehearsal |
| Domain database verifier | 107 checks passed, 0 failed | Same database job | Synthetic actors and transactions removed afterwards |
| Supabase policy verifier | 42 checks passed, 0 failed | Same database job | Policies executed on local PostgreSQL; current remote Supabase configuration remains unverified |
| Onboarding verifier | 32 checks passed, 0 failed | Same database job | Does not prove external document storage or current phone sign-in |
| Lifecycle verifier | 22 checks passed, 0 failed | Same database job | Actual domain functions/database, internal demo payment and synthetic fulfilment |
| Shared rate-limit verifier | 14 checks passed, 0 failed | Same database job | Atomic local counter; not realistic hosted load/performance evidence |
| Mobile typecheck/bundle/screens | Successful | Job 113690578724 | Expo web/Chromium screen mount and offline fallbacks, not physical Android/iOS checkout or push delivery |

## Coverage and safeguards

`tests/integration/cart-inventory-postgres.mts` exercises optimistic cart edits, concurrent last-unit purchases, idempotent booking confirmation, rollback, budget including committed branches, expired holds and revoked dietary evidence. The signature shopping chain stops unpaid by design. `scripts/verify-lifecycle.mts` composes synthetic ride and delivery lifecycle functions with balanced ledger assertions but uses the internal demo payment path. `scripts/verify-onboarding.mts` checks application routes with real database records; `scripts/verify-rls.mts` executes policy SQL locally. Fixture writers refuse production targets through `scripts/fixture-target.ts` and require explicit mock-data opt-in. Preserve these boundaries.

`.github/workflows/ci.yml` checks append-only migrations, fresh replay, schema agreement and a genuine isolated base-branch upgrade. Application `build` generates the client; it does not apply production migrations. `.github/workflows/migrate.yml` is separately dispatched and needs explicit database-deploy confirmation. No production database or provider mutation was performed by this QA audit.

## Gaps found during inspection

| Gap | Severity | Required acceptance evidence |
| --- | --- | --- |
| No authenticated deployed customer → sandbox payment → merchant → driver → delivery → reconciliation demonstration | P0 | Exact deployed SHA; real merchant-authorised catalogue; matching signed sandbox receipt; separate actor sessions; full 18-step journey and redacted records |
| No current staging/production schema, backup retention/access or completed restore/rollback proof | P1 | Isolated restore of a recent encrypted backup; row/count and schema checks; timing; application rollback; recorded RPO/RTO and accountable reviewer |
| No pilot load/latency assessment | P1 | Approved staging load profile, measured p50/p95/p99/error rate, database contention and AI/provider latency/cost; repeat after recovery |
| Worker code exists; actual cadence and escalation unproven | P1 | Three consecutive successful scheduled runs, recovery age ≤15 minutes, no unreviewed queue failures, tested alert to named operations owner |
| Legacy fixture readiness output can imply release readiness | P1 | Fixture output must explicitly remain engineering/UAT-required; skipped and synthetic gates cannot certify a commercial pilot |
| Legacy platform smoke confuses configuration cleanliness with readiness | P2 | Check health's actual `CONFIG_CLEAN_UNVERIFIED`/`BLOCKED` status; do not demand configuration `ready=false` when config is valid |
| Payment smoke workflow can claim success in an `always()` summary despite earlier failure | P1 evidence integrity | Emit provider proof only after successful smoke step; failed/skipped runs must say no payment-path proof was established |
| No representative physical-device accessibility/session/connectivity journey | P1 | Keyboard/screen-reader review, real mobile sessions, network interruption and recovery; same order/amount after retries |
| No native-speaker voice/multilingual or controlled research demonstration | P4 for explicitly scoped web pilot; required for full Noah standard | Native-speaker evaluation and consented transcripts, correct constraints and confirmation, real controlled research and injection tests |

## Current audit changes

The legacy readiness tool now calls itself a fixture engineering rehearsal and reports `CHECKS_PASSED_UAT_REQUIRED` or `BLOCKED`, never pilot approval. It preserves the engineering blocker exit contract and displays skipped/additional failures explicitly. The platform smoke now checks configuration/status consistency without confusing `enterprise.ready` with a certificate. The payment smoke workflow ties its summary to the actual smoke step outcome; failed, skipped, cancelled or absent outcomes establish no provider proof.

The auditor ran `node --import tsx --test tests/payment-smoke-proof.mts tests/pilot-ready-gates.mts`: **5 passed, 0 failed**. The new payment-summary regression actually executes the workflow's summary shell for success, failure, skipped, cancelled and absent outcomes. No payment/provider request occurs in that regression. These regressions also passed in the final full clean CI suite.

Independent payment review found a more serious pre-existing gap: a PAID write could survive a failed settlement insert, while replay returned early; a processed refund could race settlement and miss the base entries. The payment implementation owner added per-booking row locks around accounting, idempotent replay repair, immutable actual charge amounts, sticky matched refund proof and duplicate-receipt binding validation. `tests/integration/paystack-ledger-postgres.mts` was added by the independent QA owner to test PAID-write crash repair, refund-before-settlement, cross-phase concurrency, concurrent receipt insertion and refusal of a foreign receipt binding against real local PostgreSQL. **All five cases passed in final CI database job 113764693080**, independently confirmed from its logs. Provider network verification in those cases is deterministic synthetic data, not external Paystack proof.

The root implementation ledger records subsequent full-suite/CI validation and any remaining findings. This report separates inspection findings, implementation changes and executed proof.

## Reproducible validation

For the same candidate run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`; run guarded `npm run test:integration` and `verify:db`, `verify:rls`, `verify:onboarding`, `verify:lifecycle`, `verify:ratelimit` on a disposable local database only. Reuse CI for clean install and base upgrade. `npm run e2e` is a surface/security smoke, not the 18-step commercial journey. `npm run pilot:ready` is a fixture tool, not a launch decision. `npm run pilot:preflight` is read-only health/configuration evidence and explicitly requires UAT.

`npm run demo:acceptance -- <private-manifest.json> <origin>` reads health and checks a reviewed private evidence bundle. It refuses fixture data, SHA mismatches, wrong receipt/order/amount, incomplete carts, stale/future reports and sandbox TRL 7 claims. Hashes authenticate file integrity, not the truth of operator submissions. Exit 0 means `EVIDENCE_COMPLETE_REVIEW_REQUIRED`, never a TRL or release certificate.

## Required release rehearsal

Capture each mandatory 18-step acceptance action in the master directive using a real authorised catalogue, distinct customer/merchant/driver/admin sessions and the exact deployed SHA. Repeat failed payment, stale price/stock, double submit, duplicate/late webhook, merchant rejection, interrupted connectivity, unavailable driver, incorrect handover and refund/reconciliation discrepancy. Record expected and actual state, amount in ZAR integer cents, order/quote/provider references, inventory holds, ledger balance, timestamps and reviewer. No signed webhook proof means payment remains unproven. Synthetic cases must stay visibly separate from external-provider and operational evidence.

## Current local verification increment

The coordinating engineer executed the frozen source increment on 9 October 2026: **1,458 unit/regression tests passed, 0 failed, 0 skipped** (18.513 seconds); web typecheck passed; lint reported **0 errors and 3 existing navigation warnings**; production build passed. These local checks were subsequently corroborated by final clean-install CI above. The clean CI TAP run has its own measured duration; do not present the local 18.513 seconds as hosted/provider performance.

Targeted Noah checks reported **179 passed**; strengthened finite/current health and scope evidence checks reported **47 passed**. These subsets overlap the whole suite and must not be added to 1,458. The QA auditor separately executed the five workflow-summary/readiness tests described above. Physical handset sessions, native-speaking users, authorised Google/Paystack runtime and merchant operation were not involved in those results.

Local mobile typecheck was unavailable because Expo dependencies were not installed; final clean CI independently validated typecheck, bundle and 18 screens. Final database CI passed all five new accounting cases. Neither creates physical-device, live-account or merchant operating proof. No local operational database or provider credential was used. Dependency/security findings, including reported high-severity advisories, are not cleared by these checks; current reachability and remediation status belong in `NOWWW_SECURITY_REPORT.md`.

The coordinating engineer additionally exercised six HTTP boundaries against the actual built Next.js 16.4 localhost process: hostile-cookie POST → 403 guard; same-origin POST → 401 downstream authentication; originless invalid native bearer → 401 authentication; OPTIONS → 204; hostile-cookie recovery GET → 403; recovery HEAD → 403. This demonstrates middleware integration in a local production build; it used no real account/database/provider and is not hosted production proof. The server was stopped after probes.

Independent QA verdict: **engineering source regression gates passed; commercial release remains NO-GO**. Runtime merchant, payment, physical-device, restore, staffing, exploitable advisory disposition and performance proof remain launch blockers. Do not infer provider success or TRL 6/7 from the passed fixture counts.



## 10 October 2026 — merchant pickup / final catalogue work package

Implemented, independently source-reviewed, hosted validation NOT TESTED. Delivery quotations, confirmations and new/reused payment checkout require the reviewed, unchanged merchant pickup pin. Compatible Vendor/User row locks protect merchant profile changes, re-onboarding, ownership transfer and pickup confirmation. Ownership transfer clears verification. Final order creation now validates products and prices under lock for legacy/no-cart and untracked baskets; null stock remains untracked rather than fabricated. Shared CommerceError preserves existing imports. No schema, SQL or visual changes.

Local validation: 78 focused commerce/provider/profile tests passed with no failures/skips; strict scoped TypeScript and ESLint passed. Independent reviewer ran 80 focused commerce/profile/provider/demo tests and 78 policy/migration tests. Four guarded actual-PostgreSQL tests cover routing rejection, legacy checkout/collection, observed pickup-lock races and untracked product changes/rollback; execution awaits exact-source CI.

The preceding policy/demo CI [38041362533](https://github.com/perushen/nowww-enterprise/actions/runs/38041362533), source `1ccacb3a6558a864eeaa2007040e0c4ecea1c816`, was NOT a full pass: PostgreSQL 78/78 and mobile passed, but web 1,550/1,551 passed with one Node 22 ESM eval import compatibility failure; build was skipped. The test now uses a real temporary .mts child matching the runner loading path, retaining clean/drift exit status and empty-stderr checks. Original failure was reproduced on Node 22.23.3; fixed focused policy/migration tests 78/78 passed there, and Node 24 policy tests 32/32 passed. No runtime policy/workflow/SQL change was required.

Known boundary: previously issued provider links can outlive a later pickup change. New/reused link handoff revalidates, Stripe initialization-race sessions are expired, and Paystack keeps its durable attempt for reconciliation while withholding the URL. Already-authoritative settlement must still be recorded and operationally fulfilled/cancelled/refunded; no automatic retroactive Paystack expiry is claimed. Trading hours/service-zone controls and routine stock/pack UI remain separate gaps.

No production merge/deployment, hosted mutation, real provider call, customer message, charge or onboarding occurred. NO-GO remains: hosted roles/schema/integrations, actual catalogue/staff, sandbox financial proof, physical delivery, recovery, operations and security gates are unproven. TRL 6 / TRL 7 are not certified.


### Exact-source CI result: b1565a0 / run38042017448

CI tested merge `8c9baf13a2397a1f328a64c2cbf691b85b5b1b00`, with parents main `a29c07e0329371ffe7b92a36780cc0a9fb4ba196` and source `b1565a0af40645d0a91e44b73267b104e776a2ab`. Merge/source tree equality: `c5a74678c58d2991925fb6f936979c9961a7c801`. Full result FAILURE: web typecheck/lint passed, 1,562/1,564 unit tests passed, two failed and none skipped; build skipped. Failures were older proposal-store checkout and regulated merchant re-review fixture seams. Repair and fresh exact-source CI are required; successful database/mobile jobs do not establish full CI success.

Actual database results: 82/82 PostgreSQL tests, zero failures/skips, including all four new merchant tests and seven policy tests. Additional suites107+42+32+22+14=217 passed. Fresh35 and33→35 upgrade/schema agreement passed. Mobile typecheck and18/18 Expo Web screen probes passed. These counts overlap focused checks and are not summed with them.

Separate mobile install audit reported34 vulnerabilities:11 moderate,22 high,1 critical. The root web lock's9 high/4 moderate assessment does not cover mobile. Advisory reachability and remediation remain unverified; no repository-wide security clearance or native pilot approval follows from passing mobile screen probes. Hosted operations, financial proof, physical delivery and TRL remain unverified.


### Repaired candidate full CI — 10 October 2026

[CI38042454302](https://github.com/perushen/nowww-enterprise/actions/runs/38042454302) passed source `6096e2556f8fec0c54913d43ef94d07fe5058b46`, completed 2026-10-10T09:47:31Z. Exact checkout merge `6215154b2579c9262715aca8d6ab09681a22a87d` parents main `a29c07e0329371ffe7b92a36780cc0a9fb4ba196` and source6096 share tree `38a48bb67fbda592ff6095fcd82e8a970744e40f`. All three job logs independently retrieved. Web1,565/1,565 unit tests, zero fail/skip; typecheck/build passed; lint0 errors/3 existing warnings. PostgreSQL82/82 zero fail/skip,217 additional checks,35 fresh/33→35 upgrade/schema agreement. Mobile typecheck and18/18 Expo Web screen probes passed.

The two older fixture failures were repaired without relaxing runtime guards: explicit synthetic reviewed merchant/pin and reciprocal lock seams, response checks for every regulated re-review case, independent saved state, and a new unverified delivery refusal. Root and Node22 targeted checks8/8; strict scoped checks passed. This supersedes pending/failed CI for the repaired source, while retaining failures for audit history.

Code verification is not hosted or operational proof. The approved visual identity remains unchanged. Isolated Preview configuration, actual catalogue, hosted provider/delivery/refund/recovery, ordinary merchant controls and security/operations assessment remain required. No video has been recorded and no TRL certification or release approval is claimed.


### Bounded mobile critical-advisory patch

Mobile is a separate lock: its fresh pre-patch full and omit-dev audits reported1 critical/22 high/11 moderate entries. Changed exactly one installed leaf, shell-quote1.10.0→1.12.0, within react-devtools-core6.1.5's ^1.6.1 range. Mobile manifest, all direct/root versions, all other records and root web lock remain unchanged. Registry integrity, Node22 engine/range/quote contract and five bounded Node22/24 quote/advisory regression probes independently verified. Isolated npm ci --ignore-scripts installed636 packages successfully; no lifecycle scripts ran. Existing Expo/worklets optional peer warning remains.

Both fresh mobile audits now report0 critical/22 high/11 moderate entries. Counts are package entries, not proven deployed vulnerabilities. The unchanged React DevTools standalone embedded parser and native release/deep-link exposure still require separate assessment; this installed-leaf patch never certifies those bundles. Root web9 high/4 moderate remains separate. Do not use forced Expo/React Native downgrades to erase audit counts. Source `f1a13519515ec2c05baee5047125cac2d2be4098`, tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`: exact-source full CI pending. See docs/evidence/20261010-mobile-dependency-audit.json.
