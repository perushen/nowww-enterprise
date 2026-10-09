# Actor approval history — evidence custody

Date: 9 October 2026. Source commit: `f84bc6ac06ee69f4f2cbadb95adfc7823e061466`; tree `4a366dc4d0fb9784c6b3d2235687f03afa90b79c`; parent `b37edea32144d0210211d510d8bc8ade39228c9f`. Published on [PR #34](https://github.com/perushen/nowww-enterprise/pull/34), unmerged. GitHub comparison verified exactly nine allowlisted source/migration/test files. Production has not been changed.

## Implemented boundary

The authenticated administrative approval writer delegates to `applyActorApproval` in a Prisma transaction. Current applicant state/evidence is read, approval/reinstatement gate applied, and status/timestamp compared before update. Driver dispatch status is compared too, preventing an ONLINE→BUSY race from being overwritten to OFFLINE. Audit insertion failure throws and rolls back the actor change. History stores actor kind/id, authenticated operator identifier, verb, before/after states, effective note including an explicit override, checklist kinds/times and decision time. It contains no document paths or content. Existing snapshots are not invented prior history.

A dedicated admin-only API returns up to fifty decisions plus cursor, ordered by time/id, with private/no-store. The additive database migration enables RLS with no browser policies, revokes PUBLIC and existing anon/authenticated grants, and forbids update/delete/truncate with a trigger. This is append-only for ordinary operations; privileged owners can disable protections. The authorised server role must have owner access or an explicitly reviewed server-only policy. Hosted grants and schema remain unverified.

## Executed local checks

- Current-source `npm test`: **1,468 pass, 0 fail, 0 skip**, 9.073 seconds; synthetic route/service fixtures, no provider or database network.
- Typecheck: passed. Scoped ESLint: passed with no errors/warnings.
- Independent review: separate reviewer examined atomicity, races, privacy and migration; **50 targeted tests passed, 0 fail/skip**. Initial review identified missing client-table RLS; final source includes RLS denial plus explicit grant revocation. Requested deterministic admin and BUSY race tests were added.
- Final local production build: passed for the current source.

## Actual PostgreSQL CI verification

[CI 37966704576](https://github.com/perushen/nowww-enterprise/actions/runs/37966704576) completed successfully at **2026-10-09 17:33:58 UTC** for source f84bc6a. Actual checkout tested synthetic PR merge `4e692f8e01577807ec099eaa27cbe3a7359265ac` against main `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. Eight new guarded PostgreSQL tests cover merchant/driver history retention after profile deletion; actor rollback on a database audit constraint failure; update/delete/truncate denial; client role read/append denial even after SELECT/INSERT grants; forcibly overlapping admin snapshots with exactly one winner and one409; and a committed BUSY update between read/write. They use synthetic subjects in loopback `nowww_ci` only. Synthetic immutable rows intentionally remain until the disposable database is discarded. All eight executed successfully in actual PostgreSQL16.15; the complete integration suite passed64/64 with0fail/skip. Fresh35-migration replay and isolatedbase33→35 upgrade both matched the schema. Additional107 domain +42RLS +32onboarding +22lifecycle +14rate checks all passed. A separate reviewer retrieved exact-SHA metadata and actual database job logs independently, clearing the prior unexecuted-database limit for this source candidate only.

## Other CI results and custody

Web job113942751412: typecheck/build success;1,468 tests,0fail/skip; lint0errors/3existing navigation warnings. Database job113942751830: results above. Mobile job113942751876: typecheck/bundle and18/18 ExpoWeb/Chromium screen probes; no physical-device or external payment claim. Root retrieved all three actual job logs. Structured metadata: [CI summary](20261009-approval-history-ci.json). A documentation-only follow-up records this tested source without modifying it.

## Outstanding limits

Hosted migration, client/server grants and real sessions must be checked on authorised staging. The API is not a new UI design. Pagination beyond fifty entries needs hosted acceptance. Approval notification delivery remains outside the decision transaction and is not established by the audit tests. Production access, actual catalogue/provider/order/merchant/delivery/staff/recovery/security evidence still blocks the release gate. Verdict **NO-GO**; no TRL 6 or7 certification.
