# NOWWW release runbook

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


SEC-WORKFLOW-02 replacement is implemented and independently source-reviewed; exact-source CI remains pending. Do not dispatch the old main workflow. After source review, successful candidate CI and workflow availability, use the replacement on target staging / mode status with DIRECT_URL and independent identity variables; authorise atomic apply separately. Hosted role/policy predicate/access tests remain release requirements. [Private rehearsal and demo capture](NOWWW_DEMO_REHEARSAL.md).

## Staging migration safety — 10 October 2026 SAST

The manual migration workflow now defaults to **target=staging, mode=status**. Configure the selected GitHub environment's DIRECT_URL secret and independent MIGRATION_DB_HOST / MIGRATION_DB_NAME / MIGRATION_DB_USER variables; use Supabase session port 5432 or a verified direct connection. Runtime DATABASE_URL may use transaction port 6543, but migrations reject it. Production is restricted to main and requires its own exact typed confirmation and existing founder/backup/release approval.

A secret-free job validates dispatch first; dependency installation receives no database secret and runs without lifecycle scripts. Read-only repeatable-read inspection accepts a fresh empty application schema, verifies committed checksums/prefix and blocks unfinished/foreign history. Credential/provider/CLI output is suppressed, query overrides rejected, and TLS is strict for both inspection and Prisma. Status reports pending migrations without applying them; deploy requires subsequent status and schema agreement. No host rewriting, reset, repair, push or seed exists in this workflow. [Exact setup/evidence/limitations](docs/evidence/20261010-migration-safety.md).

## Latest follow-up — 9 October 2026

Source [`f84bc6ac06ee69f4f2cbadb95adfc7823e061466`](https://github.com/perushen/nowww-enterprise/commit/f84bc6ac06ee69f4f2cbadb95adfc7823e061466) adds atomic, append-only merchant/driver approval history. [CI 37966704576](https://github.com/perushen/nowww-enterprise/actions/runs/37966704576) completed successfully at **2026-10-09 17:33:58 UTC**: 1,468 unit tests, 64 actual PostgreSQL integration tests including all eight new history cases, 217 additional database checks, 35-migration fresh replay/base33→35 upgrade/schema agreement, web typecheck/build and mobile typecheck/18 screens. All tests passed without skips; lint retains three existing warnings. Actions tested synthetic PR merge `4e692f8e01577807ec099eaa27cbe3a7359265ac`. This is engineering evidence, not deployment or operational proof. Local current-source unit tests: **1,468 passed, 0 failed, 0 skipped**; typecheck and scoped lint passed. Independent reviewer reran **50 targeted tests**, all passed. No production migration, deployment, message or financial transaction was performed. Detailed custody and limits: [approval history evidence](docs/evidence/20261009-approval-history.md). Release verdict remains **NO-GO**.

Historical engineering baseline: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Previously reviewed runtime source: `58c2705c5c30a460b2e449a36577d5e5dd2abed5`; [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) passed web, actual disposable PostgreSQL and mobile checks. These are engineering results, not deployed/provider/merchant/delivery or TRL proof.
Assessment: 9 October 2026. **NO-GO — BLOCKERS REMAIN.** This is a reversible staged procedure, not authorisation to deploy, onboard businesses, message customers or charge live cards. Preserve approved NOWWW lockups/copy/design; material UI changes require founder preview approval.

## 1. Freeze and inspect

Pin the candidate SHA and clean-install CI result. Confirm PR #34's actual head/base, requested scope and unmerged status before action; never publish unrelated local dirty files. Confirm the Vercel project is `nowww-enterprise` in `om3gaholdings-projects`, serving `nowww.co.za`; do not configure the similarly named duplicate project. Record build SHA, app origin, provider test/live mode and non-secret variable presence/scope. Do not decrypt/log credentials.

Grant only needed project/database access. Provision an isolated staging database; previews must not use production data or provider live keys. Snapshot schema/history and review append-only SQL. The build does not apply migrations. Current audit cannot complete remote drift/backup/env checks without access.

## 2. Stage and recover

Use a verified recent encrypted backup/restore point and rehearse restore to an isolated target with actual row/schema/invariant checks and measured recovery time. On staging only, run `prisma migrate status`, authorised `prisma migrate deploy`, then `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`. Check intended source SHA and schema agreement before enabling new commerce.

Prefer forward-compatible additive migrations; never edit applied history, `db push`, reset, destructive seed or fixture rehearsal against production. Code rollback is insufficient: old writers do not enforce new cart/stock rules. During rollback pause new checkout, preserve provider receipts, reconcile active holds/cart/financial records and review any order in flight before resuming. Never restore a backup over newly completed payments/orders without a finance reconciliation decision.

## 3. Configure sandbox without live commitments

Founder installs Paystack test secret into server-only sensitive env, selected provider `paystack`, `PAYSTACK_LIVE_ENABLED=false`, correct HTTPS origin and matching test webhook. Do not enable automated transfers. Use separate environment webhook/credentials where possible and set expected mode. Verify Supabase auth templates/SMTP/callback origin, private/public storage policy scope, mapping and Vertex access. Missing research/voice must remain clearly labelled and scoped.

Deploy the pinned candidate to staging after access and migration authorisation. Env updates require a new deployment. Record actual deployment SHA/readiness; a Ready build is not commerce proof. Configure approved five-minute workers using correctly scoped CRON_SECRET; observe at least three scheduled heartbeats and a tested alert. Preflight requires finite non-future worker timestamps within 15 minutes and authoritative matching current-mode payment proof within seven days; generic webhook reachability is not matched commerce evidence. Recovery may move money or order state, so use sandbox-only pending work for drills.

## 4. Rehearse and independently review

Use an authorised merchant catalogue, trained merchant/driver/admin and separate customer role sessions. Execute the directive's 18-step path from sign-in/Noah cart/address through actual sandbox hosted checkout, signed event, merchant prep, driver delivery/handover and independent provider/order/ledger reconciliation. Collect timestamps, authoritative amounts/versions/audit/receipt references and redacted artifacts. Repeat declined/pending/duplicate/late payment, merchant rejection, stock/price changes, expired session, interrupted connection, no driver, incorrect OTP and refund/recovery failures.

Run current unit/typecheck/lint/build/mobile and isolated PostgreSQL CI; compare exact tested SHA with deployed candidate. Run read-only `pilot:preflight` and independently reviewed private `demo:acceptance` manifest; these tools do not approve release. Select full `docs/DEMO_EVIDENCE_TEMPLATE.json` or the new scoped `docs/DEMO_WEB_PILOT_TEMPLATE.json`; the latter still requires a reviewed `pilot_scope_approval`, single merchant/English web declaration, all excluded capabilities, real stock, delivery/exception/refund/restore/security and full financial evidence. Neither profile certifies excluded features. Performance, security, accessibility, backup/rollback and staffed support evidence must pass. Fixture-writing tools (`pilot:ready`, integration/verifier scripts, seeds) stay local/disposable only.

## 5. Release decision

An independent QA/security/finance review signs the evidence matrix and unresolved risk record. Founder must approve the concrete tested release, operating scope, merchant/driver/support responsibility, charges/settlement terms and any documented compensating control. Until then verdict stays NO-GO. Live activation/account approval does not substitute for signed test-mode proof or staffing.

Only after approval apply the reviewed production migration with a verified restore/rollback plan, promote the pinned application, confirm source/schema/origin, and enable a small staffed canary. New live credentials/payments/transfers are separately authorised financial steps. Recheck live-mode receipt binding and actual reconciliation; test proof does not certify live. Maintain launch stop authority and named support/finance owner.

## Stop / rollback conditions

Stop new purchases on incorrect amount/mode/order binding, duplicate financial commitment, auth/tenant leakage, stock inconsistency, unverified success, absent merchant/driver/support, unresolved refund/reconciliation imbalance, missing critical alerts or unavailable recovery. Keep operational records/receipts and support affected orders; do not mark cancelled/refunded without authoritative evidence. Preserve events, disable risky flags, revert compatible application only after reconciliation, and use a reviewed forward repair/restore plan. Record incident, impact, decision, reviewer and recovery proof.

## Required outputs

Release ID/SHA, CI URL, environment/schema/migration record, backup and restore report, scope/financial authorisations, 18-step and exception dossier, security/performance/accessibility sign-offs, worker/alert proof, staff runbook and refund/settlement policy, independent GO/NO-GO, compatible rollback and post-launch monitoring plan. No secret or private customer export belongs in this repository.

## Approval-history staging gate

Candidate f84bc6a adds migration `20261009_actor_approval_history` without editing earlier SQL. Stage it before enabling the new approval writer. Do not backfill old mutable snapshots as verified historical decisions. Validate `ActorApprovalDecision` exists, row-level security is enabled with no client policy, PUBLIC/anon/authenticated grants are revoked, and the append-only trigger refuses update/delete/truncate. The trusted server database role must be the owner or have a separately reviewed server-only policy; absent permission must fail closed, never disable RLS to make approval succeed. Schema migrations and hosted grants remain distinct checks. Read history through `/api/admin/approvals/history?actor=MERCHANT&id=<merchant-id>` or DRIVER, authenticated as administrator; response is private/no-store. No ordinary merchant UI change was made.

Retain old compatible source as a code rollback target and preserve new audit rows. Dropping this table destroys evidence and is not a routine rollback. Database-owner trigger/schema privileges can defeat append-only protection, so review least privilege and independent backup custody. Approval notification delivery remains outside the decision transaction and must be rehearsed separately.

