# Web operations release and rollback

## 25 October — migrations42–43 recovery dependencies

The isolated preview automatically applied all43 canonical migrations and passed exact remote checksum, RLS/ACL and guard-body verification for source `670127e`. [Hosted verification](evidence/continuation-2026-10-25/next-increment/release/README.md) records the actual read-only checks. This does not authorize production schema changes or replace authenticated role acceptance.


Candidate source is based on `9144977`; the [increment evidence packet](evidence/continuation-2026-10-25/next-increment/README.md) records the exact release commit and validation. Apply additive `20261025_transport_recovery_resolution` and then `20261025_transport_recovery_resolution_guard` after all41 existing migrations and before the recovery-aware binary. They create two private RLS tables, unique owner/reference bindings and SQL guards on immutable decisions and resolved original references. Migration43 also protects Booking inserts and identity-changing updates under the same original-reference lock, including older binaries that omit the application fence check.

**Do not roll back to a binary that ignores these fences.** Such a binary could create a delayed original trip after an operator declared it uncreated. Preserve both tables, decisions, owner bindings, triggers and all existing booking/payment data; hold affected intake with a compatible binary and prefer a forward fix. Do not delete a fence, disable its guard or clear a customer's local reference to make a retry succeed. Table owners retain maintenance authority; trigger enforcement is not protection against a privileged owner deliberately disabling or truncating it.

Local migration and synthetic dump/restore evidence is in the increment packet. Test-only cleanup disables guards inside an exclusive transaction on explicitly allowlisted loopback databases, never in application code or hosted production. No destructive downmigration, production publication or live financial action is authorized by this rehearsal.

---

25 October 2026 SAST, current source `5e1e418865de45b2e72da4dc86dd1b55cff4af05`. The reviewed strict-TLS staging repair passed 2,013 unit tests, 205 PostgreSQL integration tests, web/mobile types, build and lint (one existing warning). All 982 manifested source inputs match this commit. The existing Free staging project now has all 41 canonical Prisma migrations: remote names/checksums match, 43 app tables belong to the restricted staging login, and browser roles have no direct app-table privileges. Hosted authenticated journeys, actual funded test-wallet settlement and phone/physical operations are still unverified. [Current evidence](evidence/continuation-2026-10-25/README.md) distinguishes these boundaries. No production or live-payment activation occurred.

## 25 October 2026 candidate dependency

Apply additive migration `20261025_x402_test_attempts` (schema 41) before the new binary in the **isolated reviewed environment**. It creates private attempt persistence with RLS and uniqueness/consistency constraints. Local 40→41 application, fresh replay and a real synthetic pending-attempt dump/restore were verified. The isolated staging deployment subsequently applied all 41 canonical migrations with exact remote checksums and restricted-role ownership; production rollout and authenticated hosted journey acceptance remain unverified. See [the current packet](evidence/continuation-2026-10-25/README.md) and [x402 runbook](X402_TESTNET_RUNBOOK.md).

New x402 test preparation/submission stops when its enabling flag is removed. Retain provider ownership, unknown/pending transaction references, private terms, receipts, ledger and events. Existing durable receipts may still complete local accounting inside the permitted test environment; this never creates a new transfer. Do not recycle unknown attempts/nonces or silently reroute them to another provider.

A binary predating service controls/expiry/x402 ownership is not an automatic rollback target. Prefer a compatible forward fix. No destructive downmigration, restore over production, financial replay, production setting change or application publication was performed. Review the concrete artifact and outstanding scope/financial authorization before release. Earlier dated rollback narratives remain historical.

---

Current service-intake continuation requires additive migration40 `20261019_service_intake_controls` **before** the reviewed binary, plus all39 prior migrations. Both new tables remain private under RLS; do not grant browser access to make hosted routes work. No hosted migration occurred. Vercel Ready alone cannot prove schema compatibility or authenticated role acceptance. Initial enabled revision-zero controls are unreviewed compatibility, not service/provider/merchant approval.

A pre-intake binary ignores stored global/service stops. It is not a safe automatic rollback even if its Prisma client starts against the additive schema. Hold affected new commitments with a compatible control-aware release; prefer forward fix, retain40-schema/private audit/RLS and reconcile active/uncertain jobs and money. Rehearse actual isolated hosted runtime permissions and source/deployment binding before production authorization. Local proof: six39→40 upgrade checks and six fresh restore checks, including a paused control and actual synthetic audit decision, in [current evidence](evidence/service-intake-controls/verification-summary.json). Earlier sections retain their original source and counts.


Current paid-pilot direction and evidence are tracked in [PILOT_CAPABILITY_MATRIX.md](PILOT_CAPABILITY_MATRIX.md), [PILOT_TEST_REPORT.md](PILOT_TEST_REPORT.md) and [PILOT_RELEASE_READINESS.md](PILOT_RELEASE_READINESS.md). Results below retain their original source/date; they do not establish acceptance of later edits.

Current merchant-controls continuation adds `20261019_merchant_operating_controls` (migration39): Vendor switch/policy/revision and private audit RLS. Apply before the reviewed binary under the applicable authorization, preserve existing schema/audit/RLS, and verify actual runtime DB ownership. A pre-control binary ignores stored pauses and policy limits; it is not a safe automatic rollback target. Require a compatible forward-fix/recovery binary and reconcile active/uncertain obligations. No hosted migration or strict/live flag activation occurred. A Vercel Ready status is not sufficient: the hosted preview requires migration39 and an authorized runtime database identity before its new Prisma field reads can work. Verify isolated preview schema and authenticated roles before representing it as a functioning hosted journey. Current proof is in `evidence/merchant-operating-controls/`, including 38→39 local upgrade and fresh restore results. Older results below retain their original source.

Updated 18 October 2026 for `codex/web-operations-completion`, document-expiry source base `08a5e8f660ceb4c960915299dd600f5c36eeeedd`. Earlier web-integration source and evidence are retained below as history. See [acceptance results](ACCEPTANCE_RESULTS.md) for the exact checked source and boundaries. A local production build is not a hosted deployment. No production merge, migration, payment activation or publication was performed by this continuation.

## Current expiry continuation — 18 October 2026

Current source base: `08a5e8f660ceb4c960915299dd600f5c36eeeedd` on `codex/web-operations-completion`. The earlier web integration release dependencies below are retained. Current evidence: **1,828 unit tests, 131 PostgreSQL integration tests and 217 existing database assertions** passed; web/mobile types and lint passed; the final production rebuild passed (`n75PClLzyMyJRTplXBo6I`). The independent **36 → 38** upgrade passed three checks and four restore checks covered **39 public tables**. Fresh regression evidence records 100 controlled web groups, 26 native-component groups and two actual local Next/PostgreSQL discovery groups on build `pIFemBNL3uFXluItQ0Lrc`. The later operations fix, 22 expiry groups and 10 new operations groups passed final build/browser verification with controlled identity/HTTP. Current-head remote CI results are tracked separately in [ACCEPTANCE_RESULTS.md](ACCEPTANCE_RESULTS.md); pending results are not publication evidence.

No production migration, merge or publication has been performed. Review the current artifacts in `previews/document-expiry/` and `evidence/document-expiry/`, then complete exact-source isolated staging acceptance before requesting applicable founder authorization.

The additive `20261018_driver_document_expiry` migration adds nullable declared/verified date and decision/version fields to `OnboardingDocument`, plus private `DocumentExpiryReview` audit records and constraints. Existing uploads survive as unverified with no invented audit. Browser roles receive no access policy to the new audit table. Migration 38, `20261018_onboarding_document_privacy`, separately protects the existing `OnboardingDocument` table with RLS, no browser policies and revoked PUBLIC/anon/authenticated grants. It leaves migration 37 unchanged. Apply both additive migrations before the reviewed binary; retain the schema and privacy boundary during recovery.

**Runtime database-role gate:** hosted `DATABASE_URL` must use the table owner or a dedicated BYPASSRLS role. Verify actual hosted driver/operator routes and storage access before release. Do not use a browser/anon/authenticated database role for the server runtime, add a permissive browser policy or restore broad table grants to bypass this gate. Private storage paths and expiry-review facts remain available only through authorized narrow server projections.

Required license/registration expiry enforcement is independent of reminder/operations availability. `NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED` defaults false: unknown legacy data stays explicitly missing/pending, while known expired/rejected required documents always block new work. Strict-mode rollout requires reviewing the cohort and an approved admission decision; do not toggle the flag to conceal adverse facts. PDP/service-specific rules remain an approved-policy dependency. `NOWWW_DRIVER_DOCUMENT_EXPIRY_REMINDER_DAYS` is an engineering reminder window, default seven, bounded integer 0–90. Enough successful 50-driver cursor batches and working push cadence are required for coverage; queuing is not delivery.

An old pre-expiry binary can start against the retained nullable schema yet ignore newly recorded expiry facts. **Do not blindly roll back to it.** Prefer a forward fix; hold affected new admissions using approved operational controls, reconcile the driver/document cohort and pending reminders, and preserve active-job completion. Verify any selected recovery binary enforces the recorded adverse facts before admitting new work. Keep audit/version history, explain operator interventions and retain new tables/columns and both RLS boundaries. An old binary may also assume broader table privileges: verify its database identity and private projections before recovery; never weaken RLS or browser grants to make it run. A production restore or destructive down-migration requires its own authorization and reconciliation of changes after the restore point.

## Review and release sequence

1. Review the branch and preview images. It includes conversational Noah PR #51 plus operations changes, so review against main; do not merge an older overlapping candidate afterward without reconciliation. Preserve the separate unfinished checkout.
2. Require remote CI for this exact commit, including web/native compatibility, database invariants and browser artifacts. Retain failed-check evidence and fix causes; do not disable checks. Native CI checks compatibility but does not establish hardware acceptance.
3. Prepare an isolated hosted preview with existing infrastructure. Verify the deployment's commit, role accounts and synthetic-only dataset. Preserve all approved provider modes and live gates. A PR deployment status or public production health response alone is not an end-to-end preview journey.
4. Rehearse hosted role journeys, provider/search permission and phone/network/push scenarios. Record actual references privately and redact evidence. Never use private production actors or seed public test availability.
5. Review remaining defects and policies with the founder. Obtain applicable publication authorization for the concrete candidate; earlier instructions to push source do not override the later preview-before-publication requirement.
6. Before production schema changes, the authorized database owner takes a verified protected backup and rehearses the approved deployment/rollback plan. Apply additive migrations, deploy the reviewed commit, and run non-destructive smoke checks. Observe workers and exception queues. Payment/provider activation needs its own applicable approval and credentials.

## Database dependencies

The candidate adds, without altering main's existing migrations:

| Migration | Dependency |
| --- | --- |
| `20261014_inventory_reservations` | Product stock/variant fields and inventory reservations used by checkout/release paths. |
| `20261014_partial_adjustments` | Partial-fulfilment adjustments used by reviewed omissions/refund reconciliation. |
| `20261014_substitution_offers` | Substitution offers and replacement allocation. |
| `20261018_driver_document_expiry` | Declared/verified date fields, versioned decisions and private review audit; required by the expiry-aware binary. |
| `20261018_onboarding_document_privacy` | Existing onboarding table RLS and browser-role privilege revocation; server runtime needs table-owner/BYPASSRLS access. |

Historical web-integration tests applied 36 migrations and verified main 33 → candidate 36. The current continuation independently applies all 38, verifies baseline 36 → candidate 38 with no schema diff, and restores 39 public tables, exact migration checksums, a balanced ledger and foreign-key enforcement. These results do not establish hosted backup retention or authorize a production restore.

## Rollback procedure

The known code reference before this branch is main `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`, subject to rechecking the actual deployed commit at release time. A source revert alone is unsafe after new reservations, substitutions or adjustments exist: older code does not understand those obligations and may omit inventory allocation or refund handling.

- Stop admitting affected new transactions using the existing approved operational controls. Do not abandon active jobs, stranded parcels or unsettled money.
- Record exact deployment/database migration versions, active reservations, substitutions, adjustments, pending outbox jobs, canonical document expiry decisions/review versions, reminder cursor and unresolved financial references. Reconcile uncertain provider operations before retrying them.
- Prefer a forward fix that retains the new records and event semantics. If reverting the web binary, an authorized operator must first reconcile or safely hold every affected new record and verify compatibility of the selected binary against the retained additive schema.
- Retain the additive tables/columns and audit history. Do not run destructive down-migrations, delete ledger entries or restore over production simply to make an old binary start.
- A production restore is an exceptional, separately authorized recovery with an agreed recovery point and explicit reconciliation of all provider/job changes after that point. The local restore drill is not this authorization.
- After recovery, verify authoritative booking/payment/dispatch/payout states, inventory, balanced ledgers, support cases, notification ownership and worker heartbeats. Record who acted, why, UTC times and remaining exceptions.

## Required configuration and access

Use existing secure deployment settings; never store values in this repository or chat. Core bindings include the existing database/auth/quote secrets, canonical app origin and selected provider configuration. Existing Vertex/WIF identity should be reused; configuration presence is not live inference proof.

Live rides require the approved `NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON` and `NOWWW_TRANSPORT_SERVICE_AREA_APPROVED=true`, together with existing live transport controls. Parcel eligibility requires the approved `NOWWW_PARCEL_ENABLED`, size/handling configuration, `NOWWW_PARCEL_POLICY_VERSION` and `NOWWW_PARCEL_SERVICE_POLICY`. Partial fulfilment defaults off; `NOWWW_PARTIAL_FULFILMENT_ENABLED` requires an approved refund policy before use. Check the source contracts and existing environment validation for exact accepted values; do not invent business policy to clear a gate.

Align GitHub production `NOWWW_CRON_SECRET` with deployed Vercel Production `CRON_SECRET`; preserve the latter and canonical `NOWWW_APP_URL`. The cloud integration currently cannot read/edit protected secrets (GitHub returned 403), and no Vercel management credential is available. [The runbook](PILOT_OPERATIONS_RUNBOOK.md) gives exact mobile settings paths and safe operations/push verification. No financial worker invocation is implied.
