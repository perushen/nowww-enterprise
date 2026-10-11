# NOWWW implementation ledger


## Halal pilot scope adjustment — 11 October 2026

IMPLEMENTED: replaced the blanket demo `dietary_sources` gate with `dietary_request_safety`; default request is non-halal mutton curry for eight; templates/preparation/results disclose `halal_certified_commerce` as deferred. No runtime dietary guard, database, payment, UI or production change. VERIFIED: 35 focused tests pass, including uncertified ordinary product matching and explicit halal/allergen refusal. Native-speaker, real merchant and operational evidence remain NOT TESTED/BLOCKED as previously recorded; no TRL certification is asserted.
> **Pilot scope update — 11 October 2026:** Halal certification is not a general FreshStop/Food Lover’s pilot or demo gate. Certified halal commerce is DEFERRED until an approved halal butcher is onboarded. The default demonstration is a mutton curry for eight without a halal claim. Earlier requirements for general certification are superseded; evidence remains required for any explicitly requested dietary claim, or Noah must report it as unavailable. Merchant consent, current stock/prices, payment, fulfilment and release evidence remain mandatory. See [scope and acceptance rules](docs/pilot/HALAL_SCOPE_DEFERRAL.md).

## Isolated Preview runtime and access — 11 October 2026

This section supersedes earlier Vercel-access/configuration entries only. **NO-GO — BLOCKERS REMAIN.** Detailed Vercel project/deployment/domain/settings reads now succeed for the correct nowww-enterprise project. The previously built af343 Preview was READY but its actual protected health at 06:41:34Z had db=down and BLOCKED. Twelve branch-scoped Preview settings were created and read back, including separate quote/worker secrets and the reviewed public provider CA; no Production setting/credential was copied, decrypted or changed.

Runtime safeguards reject foreign Preview database/auth targets, accept an optional original staging password without manual encoding, retain strict CA/hostname checks through explicit pg fields, and cover browser/bearer/storage clients. Health no longer reports configuration-clean when its database or hosted auth is unavailable, and includes valid platform commit provenance. Root: **84 focused tests passed**, zero failures/skips; scoped strict TypeScript with actual Next globals and ESLint passed. Independent final review: **59 focused tests passed**, no bounded publication blocker. New full-source CI and updated hosted Preview verification are pending at this commit; prior af343 CI success is not attributed to these changes.

Hosted database authentication/schema, auth callback/email delivery, authorised merchant catalogue/stock/fulfilment, signed sandbox payment/reconciliation, delivery/failure/restore drills, staffing and real-world pilot evidence remain unverified. Paystack account verification remains pending; no payment-provider code change, hosted migration, worker call, customer message, live charge, real-business activation or production merge/deployment occurred. TRL6 VERIFIED, TRL7 PILOT READY and TRL7 DEMONSTRATED remain unestablished. Exact private inputs and next sequence: [isolated Preview setup](docs/pilot/ISOLATED_PREVIEW_SETUP.md). [Structured evidence](docs/evidence/20261011-preview-runtime.json).


## Worker hardening and CI correction — 11 October 2026

The two-merchant source 93bbe157be99b1f14c57744d9f5abe3e22b37333 failed [CI38083703121](https://github.com/perushen/nowww-enterprise/actions/runs/38083703121): database and mobile passed, but web typecheck rejected test configuration objects typed as NodeJS.ProcessEnv after Next.js added required NODE_ENV. The helper now accepts a readonly string-value configuration map, retaining runtime checks. Scoped strict verification explicitly includes the actual Next.js global declarations, rather than assuming the previous partial check represents full CI.

The existing scheduled runner now validates a public HTTPS origin before sending its credential, rejects header newlines, suppresses private provider bodies, cleans temporary responses and continues other workers after failure. Default channels remain recovery/push/WhatsApp. An explicit repository variable NOWWW_WORKER_CHANNELS=web excludes WhatsApp without claiming it ran. Neither scheduling nor production cron calls were activated. Root ran 58 focused tests, zero failures/skips; actual scoped strict TypeScript, scoped ESLint and Bash syntax passed. New-source full CI must be checked for the exact candidate commit before release.

Fresh read-only production health remains BLOCKED: recovery is stale and push has no recent heartbeat. Browse still shows FreshStop plus CityFuel/Copper Chimney/Engen/KFC; Food Lover's is absent. The 215-item Food Lover's range remains invented proposal illustration, not the branch's verified catalogue. Deployment/import remain unperformed, Paystack account verification remains externally pending and no payment source changed. Existing project/database access and merchant-confirmed data/consent remain required. NO-GO; no TRL6/7 certification. See docs/evidence/20261011-worker-hardening.json.

## Two-merchant proposal scope — 10 October 2026

User scope: FreshStop and Food Lover's Market only; Paystack account verification remains pending and payment code is unchanged in this package. Default discovery now filters the public catalogue, direct storefront links, Noah, shared quote product selection and WhatsApp by stable merchant IDs. Admin and historical orders are retained. An explicit scope value `all` restores wider discovery. CI uses that opt-out for legacy synthetic fixtures; dedicated tests unset it and verify the default restrictions. Unlocated proposals remain visible without a fabricated delivery distance or coverage.

The Food Lover's seed has 215 existing illustrative products, not merchant-authorised inventory. Preparation is now a database-free dry run by default. Explicit application requires target acknowledgement, runs atomically, refuses operational/confirmed/foreign records, and withdraws only its own orphaned proposal IDs. Unknown branches have no invented coordinates. Illustrative descriptions no longer claim supplier halal verification. A blank merchant CSV template and source/import instructions are in `docs/pilot/`.

Root independently ran 52 focused tests: all passed, zero failures/skips. Actual strict scoped TypeScript and scoped ESLint passed. The prior exact head a1356949671ee263e3b124280a9110a17d37a429 passed all three jobs in [CI38082691604](https://github.com/perushen/nowww-enterprise/actions/runs/38082691604); that result predates this merchant package. New-source full CI is pending publication.

Read-only production browse still lists FreshStop, CityFuel, Copper Chimney, Engen and KFC, and does not contain Food Lover's. No production deployment, database seed, merchant onboarding, customer message or payment was performed. Existing Vercel scope access and accepted database credentials remain external access gates. True branch catalogue/prices/stock/dietary evidence and merchant consent remain necessary. This is source-tested proposal preparation, not TRL6/7 or live pilot completion. NO-GO remains. Evidence: `docs/evidence/20261010-two-merchant-scope.json`.

## Focused lifecycle worker and live readiness check — 10 October 2026

A bounded worker repaired a reproducible Paystack checkout race in `lib/paystack-payments.ts` and added two regressions in `tests/paystack.mts`. The customer no longer receives a link when a fresh booking/merchant/amount/pickup read rejects the checkout after a provider wait. The durable attempt stays available for reconciliation. Root independently reviewed the existing 409 API classification and reran the 40 focused provider/pickup/payment-event tests: all passed, zero failures/skips. Scoped ESLint passed. These use synthetic provider responses; they are not external Paystack evidence.

Baseline exact source `ab7272b7321e4ecfd2a8a517b50c2b24c07b2004` passed full [CI38072313308](https://github.com/perushen/nowww-enterprise/actions/runs/38072313308), completed 17:38:49Z: 1,584 unit tests, 82 actual PostgreSQL tests, 217 additional database checks and 18 Expo Web screen probes. Root retrieved all three job logs. This CI result predates the new checkout change; do not attribute its full counts to the new source.

Fresh read-only production health and `pilot:preflight` at 2026-10-10T19:58:40.837Z confirm reachable database and reported admin/login/payment configuration. Preflight still exits 1: payment webhook proof, recovery heartbeat and push readiness fail. The production database is reachable; separate staging password authentication remains unverified. Vercel deployment read returned scope permission 403. No browser sign-in, worker mutation, payment, message, migration or production deployment was attempted.

Required external gates: save the original staging password as `MIGRATION_DB_PASSWORD` in the restricted staging environment; obtain existing Vercel project access and configure isolated Preview; execute approved sandbox checkout with real signed receipt; restore approved five-minute worker scheduling and observe three successes; demonstrate actual authorised merchant catalogue/fulfilment, driver delivery, reconciliation and failure cases. Do not use a webhook-configured flag as payment proof. Existing links cannot be revoked by the new guard; verified late-payment refunds/reconciliation remain necessary.

Status: checkout change IMPLEMENTED / LOCALLY TESTED, new-source CI PENDING, hosted acceptance BLOCKED. NO-GO; TRL6 VERIFIED, TRL7 PILOT READY and TRL7 DEMONSTRATED remain unestablished. [Structured evidence](docs/evidence/20261010-pilot-lifecycle-worker.json).


## Staging password input correction — 10 October 2026

Status: IMPLEMENTED AND LOCALLY TESTED; HOSTED CONNECTION BLOCKED.

The latest observed hosted attempt remains run 38058817377, attempt 2, runtime source efd6c76ee8e1e4e19cec34ddf9b66ce806e0d736. Its database job 114239074823 rejected password authentication at 2026-10-10T14:47:51Z (16:47 SAST), after DIRECT_URL metadata showed a save at 14:44:14Z. No migration history, migration apply or schema agreement succeeded. A subsequent secure dashboard login timed out; no authenticated Supabase session was established.

The staging migration and policy workflows now accept an optional environment secret named `MIGRATION_DB_PASSWORD`. Its value is the original database password, not an encoded component or complete URI. The shared connection validator assembles the session URI from the three existing independent identity variables, encodes the password exactly once and retains strict TLS, port 5432, hostname verification and all existing validation. If present, this secret takes precedence over DIRECT_URL; there is no retry with another credential, trimming, decoding or password guessing. This option is refused for production. Existing DIRECT_URL behavior remains supported when the separate password is absent.

Tests: 97/97 focused migration, TLS and policy tests passed, zero failures or skips; scoped ESLint passed. Added cases cover reserved characters, Unicode, literal percent sequences, surrounding spaces, credential injection, malformed identity, secret-redacted refusals and production isolation. This is local evidence only; full hosted CI and the new staging credential path have not been verified.

Minimum private action: [GitHub staging environment](https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit) → Add environment secret → Name `MIGRATION_DB_PASSWORD` → Value: the original password currently set for separate Supabase project `nowww-staging` / `zrjnxfwehbitqwzerwli` → Save. Do not use the Supabase account login password, production database password, API key, encoded password or full URI. Do not paste it into chat. The offline encoder is no longer needed for this option. Saving a secret is not evidence that authentication passed.

After this action, execute one read-only staging/status check at the new reviewed candidate SHA with blank deploy confirmation. Require the actual fresh/0-applied/35-pending result before the previously reviewed conditional staging migration step. No production changes, migration retries, resets, financial actions or readiness certification were made. Verdict remains NO-GO; hosted sandbox commerce and TRL evidence are outstanding.


## Latest hosted check — 10 October 2026, 16:15 SAST

**BLOCKED: staging password authentication rejected.** URI parsing is now corrected. Root inspected only DIRECT_URL saved metadata (2026-10-10T14:06:14Z) in the restricted staging environment; the credential value was never accessed. Read-only run38056364976 attempt4 at source7427dfe890791beb4ac505b98863592d84086707 reached authentication and failed14:08:18Z (database job114231413222; validation114231414062 passed).

A small independently reviewed diagnostic improvement was implemented in `scripts/migration-safety.mjs` and `tests/migration-safety.mts`, exact commit `efd6c76ee8e1e4e19cec34ddf9b66ce806e0d736`. Password rejection (28P01) and broader authentication/access rejection (28000) now produce separate fixed, redacted messages. No connection validation, TLS, workflow, SQL or migration behavior changed. Local91/91 migration/policy/TLS tests and scoped ESLint passed. Full CI [38058693651](https://github.com/perushen/nowww-enterprise/actions/runs/38058693651) completed successfully for exact efd source. Prior documentation CI38057524528 passed exact d82 source. No new full-suite test counts are inferred from these CI verdicts.

The single new read-only diagnostic run [38058817377](https://github.com/perushen/nowww-enterprise/actions/runs/38058817377/job/114232718536), sourceefd, staging/status/blank confirmation, failed at14:15:11.0191482Z with `Database password authentication was rejected`. Validation114232697560 passed; database job114232718536 failed; canonical completion14:15:13Z independently verified. No hosted migration history or schema agreement was verified; no migrations ran. This outcome identifies the provider's password-rejection class without proving whether the cause is original password, incorrect encoding or provider credential cache.

Minimum private founder action: build the entire URI from the **original** password most recently set for separate `nowww-staging` project `zrjnxfwehbitqwzerwli`, encode only that password once, and save the entire URI as the existing staging DIRECT_URL secret. The delivered standalone `NOWWW_Staging_URL_Helper.html` performs this locally with fixed verified identity, no network/storage APIs and restrictive CSP. Download/open locally, enter original password, Build URL, Copy complete URL, then [GitHub staging settings](https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit) → Edit DIRECT_URL → Value → Save. Helper independently tested with synthetic reserved characters, Unicode and literal percent encodings; empty/stale output, invalid character and page-exit clearing verified. Never enter credentials in chat or an online encoder. A copied URL remains in clipboard until replaced.

```text
postgresql://postgres.zrjnxfwehbitqwzerwli:ENCODED_PASSWORD@aws-1-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require
```

No further unchanged-secret retry is planned. Successful read-only status showing fresh=true/0applied/35pending remains required before conditional isolated staging migrations; Data API grant review remains required before fixtures/application use. Preview configuration, hosted sandbox lifecycle and real pilot evidence remain outstanding. NO-GO; TRL6 VERIFIED, TRL7 PILOT READY and TRL7 DEMONSTRATED are not established.

## Historical hosted staging and source verdict — 10 October 2026, 15:26 SAST

**NO-GO — BLOCKERS REMAIN.** Reviewed source `e94e79257a25b62d17cc09d0a7b21aab28a52bf2` passed [CI 38055488819](https://github.com/perushen/nowww-enterprise/actions/runs/38055488819): 1,577 unit tests, 82 actual PostgreSQL tests, 217 additional database checks, 35 fresh migrations / 33→35 upgrade / schema agreement, web typecheck/build and mobile typecheck/18 Expo Web screens. Zero test failures/skips; lint has zero errors and three existing warnings. Synthetic checkout `f660bbdbc50dcbab6dbaeb733af83b85137ed2a4` has the same `fa27d191e4889b4f92642bacc8aee1b6bd518976` tree as source and the verified base/source parents. [Structured evidence](docs/evidence/20261010-staging-tls-ci.json).

GitHub staging DIRECT_URL secret presence is verified without reading its value. Official Supabase CA was independently sourced and saved as staging-only MIGRATION_DB_CA_CERT. Strict TLS remains enabled, including hostname verification. [Hosted read-only run 38055623847](https://github.com/perushen/nowww-enterprise/actions/runs/38055623847) now reaches authentication and reports **database authentication or authorisation rejected**. Certificate validation no longer blocks this connection. Authentication, migration history, schema agreement and hosted commerce remain unverified; no schema deployment was attempted. [Trust source, tests and result](docs/evidence/20261010-staging-tls.md).

**Next required access action:** privately correct DIRECT_URL in the [restricted GitHub staging environment](https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit), using the PostgreSQL password belonging to separate `nowww-staging` project `zrjnxfwehbitqwzerwli`. Session endpoint/user/database are independently configured and already match. URL-encode the password once; retain TLS and port 5432. If unavailable, the founder must manage/reset that staging password in their Supabase dashboard; the agent must not change it or receive it in chat. Re-run candidate-branch staging/status before any isolated migration. No production credentials are copied.

Vercel Preview runtime variables, real merchant catalogue/consent, provider sandbox signed receipt, merchant-to-driver fulfilment/delivery, reconciliation, failure/recovery/security/operations evidence and demo video remain outstanding. TRL6 VERIFIED, TRL7 PILOT READY and TRL7 DEMONSTRATED are not established. Prior dated sections below are historical and superseded where they conflict with this current result.


## Historical staging inspection — 10 October 2026, 14:30 SAST

Supabase sign-in is VERIFIED after founder handoff. The separate healthy `nowww-staging` project `zrjnxfwehbitqwzerwli` has zero public tables; its overview reports no migrations/backups. GitHub staging environment is now created, limited to branch `codex/noah-constraints-2-2`, with verified MIGRATION_DB_HOST / MIGRATION_DB_NAME / MIGRATION_DB_USER values saved. Its DIRECT_URL secret is still missing. No hosted migration or runtime journey has run. [Exact inspection and next action](docs/evidence/20261010-staging-access.md). This clears the former sign-in/access blocker only; release and TRL verdicts remain NO-GO.

## Historical candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview remains unconfigured; Supabase sign-in and isolated staging inspection are now verified, with an empty public schema and a missing GitHub staging DIRECT_URL secret. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


## Policy and demo work package — 10 October 2026 SAST

SEC-WORKFLOW-02 replacement is **IMPLEMENTED / CI PENDING**: secret-free dispatch validation, explicit staging/status defaults, exact target confirmation, main-only Production, independently bound session/direct credentials, strict certificate checks, read-only repeatable status with nonzero drift verdict, atomic apply/check/commit and redacted errors. Existing SQL is unchanged. The configured named-policy/grant checks are not a complete predicate/extra-policy or hosted RLS review.

Demo preparation adds private pending capture forms and an 18-step rehearsal/video protocol. It creates no merchant/order/payment, calls no service and leaves evidence unverified. Root verification: **93 targeted tests pass, 0 fail/skip** (46 migration +32 policy +15 demo acceptance/preparation); scoped checks are recorded in the work-package evidence. Seven new actual PostgreSQL policy cases await exact-source CI. No hosted workflow was dispatched.

Preview was freshly inspected on 10 October: **no environment variables added**. Supabase sign-in reached a separate Google authentication destination blocked by automatic approval review; no Supabase staging inspection or credential entry is claimed. Isolated hosted acceptance remains BLOCKED.

Independent residual dependency review found validated tooling paths (ESLint glob, Prisma config/dev/Studio) and no direct residual imports among 446 application/library/component/script sources at source4122. Generated/deployed traces and hosted exposure remain unverified. **9 high/4 moderate package entries remain unresolved**, not accepted risk. [Static review and limits](docs/evidence/20261010-dependency-reachability.json). New work does not certify TRL or approve release. [Rehearsal and footage protocol](NOWWW_DEMO_REHEARSAL.md).

## Dependency follow-up — 10 October 2026 SAST

SEC-DEP-02 / dependency owner with independent root review: semver-compatible lock-only leaf refresh,18 records/27 satisfied parent constraints; root/direct versions unchanged. Fresh audit9 high4 moderate (full),4 high4 moderate (omit-dev). **VERIFIED** clean install/46 focused tests; full updated-lock CI **VERIFIED** on source340be5e in [CI 38039180066](https://github.com/perushen/nowww-enterprise/actions/runs/38039180066): 1,514 unit / 71 actual PostgreSQL tests, 217 additional database checks, web build/typecheck, 18 screen probes; independent review checked all three logs, source-tree custody and three peer ranges. [Exact-source evidence](docs/evidence/20261010-dependency-ci.json). Remaining findings and all hosted release gates stay **BLOCKED/PARTIAL**. [Evidence](docs/evidence/20261010-dependency-refresh.md).

## Migration work package — 10 October 2026 SAST

DB-MIG-02 / Database-SRE owner; independent migration-safety reviewer. Files: .github/workflows/migrate.yml, prisma.config.ts, scripts/migration-{safety,inspect,runner}, unit and PostgreSQL tests. Separate manual staging/production selection, secret-free dispatch validation, exact identity binding, session/direct migration URL, strict TLS, fresh/failed/diverged history handling and redacted fixed-argv Prisma commands are implemented. **VERIFIED** within local 46 focused tests and scoped typecheck/lint; all seven added PostgreSQL cases **VERIFIED** on PostgreSQL 16.15 in [CI 38007829863](https://github.com/perushen/nowww-enterprise/actions/runs/38007829863) for source7920703; complete CI passed 1,514 unit / 71 PostgreSQL tests, 217 additional checks, web and mobile checks. [Structured custody](docs/evidence/20261010-migration-ci.json). Hosted environment/run remains **BLOCKED**. No existing SQL migration, runtime commerce logic or approved UI changed. [Detailed evidence](docs/evidence/20261010-migration-safety.md).

## Deployment access update — 9 October 2026

Authorised browser access is now VERIFIED. Production remains at `a29c07e`; candidate preview `8b8ff71` is Ready. Explicit Preview and Pre-production filters contain **no environment variables**; no shared variables are linked. Production lists 21 scoped names but lacks `DATABASE_URL`, the `NEXT_PUBLIC_SUPABASE_*` client settings and `NOAH_QUOTE_SECRET` expected by the inspected candidate. Connector runtime fetch still returns project/team authorization 403; browser health navigation was client-blocked. No runtime health, database connection or checkout success is claimed. [Inspection and exact safe setup](docs/evidence/20261009-vercel-environment.md). Verdict remains **NO-GO**.

## Latest follow-up — 9 October 2026

Source [`f84bc6ac06ee69f4f2cbadb95adfc7823e061466`](https://github.com/perushen/nowww-enterprise/commit/f84bc6ac06ee69f4f2cbadb95adfc7823e061466) adds atomic, append-only merchant/driver approval history. [CI 37966704576](https://github.com/perushen/nowww-enterprise/actions/runs/37966704576) completed successfully at **2026-10-09 17:33:58 UTC**: 1,468 unit tests, 64 actual PostgreSQL integration tests including all eight new history cases, 217 additional database checks, 35-migration fresh replay/base33→35 upgrade/schema agreement, web typecheck/build and mobile typecheck/18 screens. All tests passed without skips; lint retains three existing warnings. Actions tested synthetic PR merge `4e692f8e01577807ec099eaa27cbe3a7359265ac`. This is engineering evidence, not deployment or operational proof. Local current-source unit tests: **1,468 passed, 0 failed, 0 skipped**; typecheck and scoped lint passed. Independent reviewer reran **50 targeted tests**, all passed. No production migration, deployment, message or financial transaction was performed. Detailed custody and limits: [approval history evidence](docs/evidence/20261009-approval-history.md). Release verdict remains **NO-GO**.

Historical engineering baseline: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

9 October 2026. Release verdict: **NO-GO — BLOCKERS REMAIN**. This ledger is evidence-scoped: VERIFIED denotes the stated executed engineering checks only. IMPLEMENTED BUT UNTESTED is classified NOT TESTED until checks run; external BLOCKED cannot be cleared by fixtures. No production deployment, external account mutation, actual provider payment/refund, real merchant onboarding or customer message is asserted.

## Source and baseline

Review PR #34, branch `codex/noah-constraints-2-2`. Initial inspected head `17ba490701e0ff8b1617c0ab15354fd032395a93`; main `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. Existing scoped CI run 37890649120 passed web/mobile/database with 1,401 unit and 51 PostgreSQL integration tests plus 107 domain, 42 policy, 32 onboarding, 22 lifecycle and 14 rate-limit checks. Fresh replay/upgrade reached 34 migrations. That baseline does not cover subsequent working-tree edits or a production system.

## Published candidate

Source `58c2705c5c30a460b2e449a36577d5e5dd2abed5`, tree `150c47a4d59061218fc282ef2a21cf5a4fe99a02`; [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) successful in all three jobs. The root retrieved actual job logs; independent QA review is tracked in NOWWW_TEST_REPORT.md. The documents-only follow-up does not change this tested runtime source. The PR remains a release candidate, not evidence of deployment.

## Current work packages

| ID / owner | Change and exact source scope | State and actual verification | Remaining review/gate |
| --- | --- | --- | --- |
| SEC-HIST-01 / root security implementation + independent approval-history reviewer | `lib/actor-approval.ts`, approval/history routes, new additive migration/model, route/PG tests: every operator transition and evidence snapshot in one transaction; all transitions use versioned compare-and-swap, drivers also match current dispatch status; private paginated history; client RLS denial and append-only trigger | VERIFIED in 50 independently rerun targeted tests and local 1,468-test suite/typecheck/scoped lint; actual PostgreSQL CI: 64 integration tests, all eight new history cases, 217 additional checks and fresh/upgrade schema agreement passed | Apply and verify migration/grants/server-role in authorised staging; notifications remain outside this transaction; owner can alter database protections; historical snapshots are not backfilled as fabricated decisions |
| AUD-01 / readiness auditor | Root system audit, architecture, gap/dependency map, evidence baseline/ledger/register, runbook/founder actions | VERIFIED, source audit only; QA independently checked baseline and dashboard/source traces; documentation has no runtime effect | Current private env/schema/SHA and complete operational evidence blocked |
| PAY-02 / payment architect | `lib/paystack-payments.ts`, `lib/payments.ts`, `lib/ledger.ts`: qualified signed mode-specific payment/refund proof, sticky processed receipts, duplicate binding, replay ledger repair, persisted charge/credit accounting and Booking row-lock serialized financial writes | VERIFIED, targeted synthetic tests: 53 pass/0 fail; lint passed scoped files. External provider not called | Whole-candidate CI and independent real-PG tests passed; actual sandbox signed payment/refund/reconciliation still missing |
| PAY-03 / payment architect | `lib/payment-return.ts`, existing success page/Paystack webhook route: authoritative refunded return state and matched test/live heartbeat | VERIFIED in targeted synthetic return/webhook cases; existing layout retained, only accurate refunded status copy | Browser/device receipt flow; current provider mode and refund proof |
| QA-PG-01 / independent QA | `tests/integration/paystack-ledger-postgres.mts`: five guarded real-PostgreSQL payment ledger race/invariant tests | VERIFIED, CI 37913705286 database job 113764693080: all five pass among 56 integration checks | Actual provider network/hosted catalogue/production database remain outside fixture scope |
| MER-02 / marketplace/logistics | Vendor orders ack: owned pre-acceptance reasoned rejection, transactionally durable cancellation/refund intent/audit/outbox, prepare/ready vendor+booking locks and fresh-state guard; no new rejection UI | VERIFIED, synthetic targeted 17 tests (11 rejection + 6 audit) pass/0 fail; no provider refund/customer delivery | Actual merchant portal usability and signed refund/notification UAT; paid stock not implicitly returned |
| NOAH-02 / AI lead | `lib/meal-plans.ts`, `lib/ai/noah.ts`: exact owned-pantry ingredient exclusions, conservative partial/negated amounts, preserved recipe steps/context/reset; uncertain/range/foreign/zero/fractional/compound group counts clarify; disclosed safe default; external model deadline/abort and bounded output | VERIFIED, targeted 11-file 179 tests pass/0 fail/0 skipped; targeted ESLint passed | Real catalogue/complete quantities, external model behaviour/cost, native voice/multilingual and research remain unproven |
| GATE-02 / chief architect | `lib/demo-acceptance.ts`, CLI/template/tests: explicit full Section 17 vs single-merchant typed-English web profile, declared excluded capabilities and reviewed scope approval, financial/physical delivery/security/recovery evidence retained | VERIFIED in final local full suite; no founder scope approval or authentic operational artifact is invented | No release or TRL certification from validator; actual independent operator artifacts mandatory |
| EVID-02 / independent QA | `scripts/pilot-ready.ts`, `scripts/e2e-platform.ts`, `.github/workflows/smoke-payment.yml`, `tests/payment-smoke-proof.mts`: fixture-only output, known health-status consistency and outcome-conditioned provider summary | VERIFIED, targeted 5 tests pass/0 fail; summary exercised across five outcomes; fixture/status source checks | Skipped, failed, local synthetic or partial checks never claim commercial readiness |
| DOC-02 / readiness auditor | README technical onboarding/configuration/readiness claims corrected to explicit local-only demo guards, selected Paystack, real Vertex credentials, separate migration/release and dated evidence; approved product tagline retained | VERIFIED, source inspection/document link and fence checks; no runtime code change | Actual deployed/UAT evidence still required; historical handover/pilot counts are not current proof |
| REP-01 / subsystem leads | Root test/security/payment/Noah/pilot operations/TRL 6/pilot plan reports | VERIFIED, source/evidence documentation scope; statuses preserve missing external acceptance | Independent release assessment and operational original artifacts |

Local targeted counts overlap; do not add them together. Published candidate complete-suite count is 1,458 tests. New five database tests executed on actual disposable PostgreSQL in CI; they use synthetic provider seams. Initial CI17ba490 remains historical evidence; the new published SHA and CI are current candidate engineering evidence.

## Final candidate engineering checks

Final local `npm test`: **1,458 passed, 0 failed, 0 skipped**, 18.513 seconds; web typecheck and production build passed; lint had 0 errors and 3 existing warnings. Local mobile typecheck could not complete because Expo dependencies were not installed; it was not a mobile source pass. The published [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) then installed mobile dependencies and passed typecheck plus 18/18 screen mounts.

Actual CI logs: web 113764692958=1,458 pass/0 fail/0 skip, type/build success, lint 3 existing warnings; database 113764693080=56 pass/0 fail including five new actual-PG payment race/crash tests, fresh 34/schema agreement and33 → 34 upgrade; additional107 domain + 42 RLS + 32 onboarding + 22 lifecycle + 14 rate checks all pass; mobile 113764693232=typecheck/18 screens success. Six actual built-local origin/auth/CORS/recovery GET/HEAD HTTP probes passed without real actor/database/provider. These results bind to `58c2705c5c30a460b2e449a36577d5e5dd2abed5` and do not certify deployed payment, delivery, staffing, security or TRL readiness.

Runtime preflight now requires finite non-future timestamps (up to 60-second clock tolerance), recovery/push/WhatsApp worker ages ≤15 minutes, valid nonnegative finite backlog ages, and authoritative matching test/live payment proof within seven days. Generic signed-webhook reachability/configuration flags do not establish commerce proof. The first-merchant web evidence profile still requires reviewed scope approval and mandatory financial/delivery/refund/restore/security gates.

## Ownership and independent verification

| Critical subsystem | Implementation owner | Independent verification owner / boundary |
| --- | --- | --- |
| Identity and tenant boundaries | Full-stack/security engineer | QA/security reviewer distinct from implementer; current hosted role UAT unproven |
| Database/cart/inventory | Database/commerce architect | QA real-PG concurrency plus SRE staged migration/restore review |
| Payments/ledger/refunds | Payments architect | QA five guarded PG race tests plus finance original provider/order reconciliation |
| Merchant/dispatch/delivery | Marketplace/logistics engineer | QA separate actor sessions plus pilot lead witnessed physical operation |
| Noah tools/model | AI lead | QA catalogue/permission benchmarks plus native reviewers for languages/voice |
| CI/workers/backup/alerts | SRE | Independent QA recovery/load/restore observation |
| UX/privacy/staff operations | UX/privacy/commercial owners | Independent accessibility/privacy review and merchant/operator unaided rehearsal |
| Final readiness/TRL dossier | Readiness auditor | Independent QA checked baseline traces; final representative demonstration assessor still required |

These engineering role assignments coordinate this inspection. They do not assert that named operational staff, legal advisers or an accredited external assessor are engaged. Initial independent source review is not a completed production security or TRL assessment.

## External / deferred / out-of-scope ledger

| Capability | Status | Boundary |
| --- | --- | --- |
| Current scoped deployment/staging database/backup | PARTIAL / BLOCKED | Browser project access and exact deployment source SHAs VERIFIED; connector runtime fetch denied. Preview and Pre-production contain no environment variables; isolated DB/schema/backup and runtime journey remain blocked |
| Actual authorised merchant products/stock/pickup/zone/hours | BLOCKED | Proposal storefronts/fixtures never establish participation or current inventory |
| Authoritative sandbox provider journey | BLOCKED | Founder configuration progress is not signed transaction delivery; live approval separate |
| Staffed merchant/driver/support/finance end-to-end delivery | NOT TESTED | Distinct role sessions, physical handover, exceptions and independent reconciliation required |
| Routine stock/pack UI and merchant trading/service controls | PARTIAL / MISSING | API exists; ordinary merchant controls/hours/zones absent; developer-operated stock edits do not satisfy independent operation |
| Structured product variants / multi-staff membership | MISSING | Fixed-pack SKUs and single owner possible only in explicit scoped agreement |
| Alert/cadence/load/accessibility/restore/rollback | NOT TESTED | Source mechanisms and plans exist; operating tests/evidence absent |
| Controlled Google research | MISSING | Requires authorised bounded adapter/source/injection/cost proof; SDK alone is not research |
| Speech/native isiZulu/Afrikaans and mixed language | PARTIAL | Benchmarks are definitions, not executed native/speech accuracy |
| Real WhatsApp device parity | PARTIAL | Shared backend exists; account/receipt/device/opt-in/queue proof absent |
| Persistent preference consent/view/edit/delete/export | MISSING | Conversation cart constraints do not equal consent-controlled personalisation; global model flag is not per-customer consent |
| True single payment/split multi-merchant checkout | OUT OF SCOPE for first merchant; MISSING for expanded scope | Existing plan branches are independent per-merchant checkouts; no consolidated financial commitment is claimed |
| Paid private safety response/provider partnerships | OUT OF SCOPE for first merchant | Separate commercial/legal/partner gates; existing safety routes not proof of operational responders |
| Live charges, automated transfers, production release | BLOCKED, explicitly approval-gated | Current engineering instruction does not authorise money movement or irreversible production actions |

No capability is silently DEFERRED: a reduced `first-merchant-web` decision needs reviewed founder scope approval and disclosed exclusions. Full Section 17 still requires its research/voice/native/channel evidence. See NOWWW_GAP_REGISTER.md for severity, owner, remediation and acceptance records. Preserve approved identity and require preview approval before material UI changes.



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
