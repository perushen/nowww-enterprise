# NOWWW TRL evidence baseline

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Assessment date: 9 October 2026. **No TRL level is certified by this baseline.** Engineering test maturity and live operational demonstration are different evidence classes.

| Evidence ID | Observed evidence | Environment/time/version | Supports | Does not establish |
| --- | --- | --- | --- | --- |
| BASE-CI-01 | CI 37890649120 three successful jobs; logs independently inspected | 2026-10-09 05:55:07 UTC completion; `17ba490701e0ff8b1617c0ab15354fd032395a93` | Compilable integrated candidate; 1,401 unit, 51 PG integration checks plus domain, policy, onboarding, lifecycle and rate-limit checks | Deployed checkout, actual provider, merchant operation or TRL 6 exit |
| BASE-DB-01 | Empty replay + base-schema upgrade and schema agreement | Disposable PostgreSQL 16, 34 migrations | Additive schema and local transaction/policy invariants | Production drift, populated restore, DDL timing or backup recovery |
| BASE-MOB-01 | Mobile bundle/typecheck/screen smoke successful | Same CI SHA; Expo web/Chromium | Screen mount/offline contracts | Physical Android/iOS checkout/GPS/push/accessibility |
| BASE-AUTH-01 | Founder reported email received/sign-in successful | Founder observation in conversation; no new staged record this audit | One reported real sign-in | Both account templates, recovery, present role sessions or independent reproducible UAT |
| BASE-PAY-01 | Founder screenshots indicate test webhook/key screen, compliance sections completed | 9 October founder setup reports/screens | Setup progressed | Live activation, any matched signed sandbox charge/refund/settlement |
| BASE-WEB-01 | Public homepage reachable | Current assessment retrieval | Public landing availability | Authenticated API, database, deployed SHA or working cart |
| BASE-ACCESS-01 | Operational local credentials absent; Vercel denied scope earlier on 9 October | No subsequent re-authorisation evidence | Exact access blocker | Current env values, remote schema or provider readiness |

The public health/catalogue could not be retrieved in this assessment. Prior `docs/ENTERPRISE_2_2_STATUS.md` health samples retain their historical timestamps and must not be promoted to current evidence. No authorised actual merchant catalogue, full signed sandbox journey, staffed delivery/reconciliation, restore/load/security sign-off or representative real-world pilot demonstration was observed.

## Current published source increment

Source `58c2705c5c30a460b2e449a36577d5e5dd2abed5`; [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) passed all three jobs. Actual logs retrieved by root show 1,458 unit tests (0 failed/skipped), web typecheck/build success and lint 0 errors/3 existing warnings. Database: 56 integration passes including five new actual PostgreSQL payment race/crash cases; fresh 34migration replay and33 → 34upgrade with schema agreement;107 domain/42 RLS/32 onboarding/22 lifecycle/14 rate checks pass. Mobile installed dependencies and passed typecheck/18 screen mounts, resolving the earlier local missing-dependency limitation. Six built-local HTTP origin/auth/CORS/recovery GET/HEAD probes passed with no actual actor/database/provider. Independent QA source/log review is recorded in NOWWW_TEST_REPORT.md.

These results strengthen integrated engineering evidence only. No current deployed SHA/schema, authorised merchant catalogue, external sandbox signed payment/refund, physical delivery, restore/load/staff or representative operational demonstration was observed. Historical baseline rows retain their dates and scope; they do not turn into current runtime claims.

## Separate readiness states

| State | Current verdict | Evidence needed |
| --- | --- | --- |
| TRL 6 VERIFIED | NOT VERIFIED | Versioned relevant environment; integrated 18-step acceptance and failure/recovery; sandbox provider proof; security/load/restore/operations dossier independently reviewed |
| TRL 7 PILOT READY | NO-GO — BLOCKERS REMAIN | All mandatory release gates including merchant/driver/staff/support/settlement approval and full dress rehearsal |
| TRL 7 DEMONSTRATED | NOT DEMONSTRATED | Representative real-world customer/merchant/authorised live payment/physical delivery/reconciliation plus measured reliability/feedback |

Use NOWWW_TRL6_EVIDENCE.md, NOWWW_TRL7_PILOT_PLAN.md and NOWWW_TRL7_EVIDENCE_REGISTER.md for collection and review. Unit count, DNS verification, masked credentials, account activation or a health flag alone cannot certify any of these states. Synthetic fixtures must remain labelled; private evidence is stored separately with redacted references in this repository.

