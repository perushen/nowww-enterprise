# Transport recovery migration and local restoration evidence

Recorded 2026-10-25 against the working candidate based on commit `91449778d5d574558f64f4378b0da6ff2bc17392`; exact relevant source hashes are in `restore-verification.json`.

- Existing synthetic database `nowww_web_20261032` upgraded from canonical migration 41 to 42 successfully.
- Verified that disposable database names `nowww_web_20261033` and `nowww_web_20261034` were absent before creating them. Applied all 42 canonical Prisma migrations to empty database 33; raw CLI output is `fresh-migrations.log`.
- Inserted one explicitly synthetic recovery request and immutable operator decision in an atomic transaction. The request was durably `FENCED`.
- Used PostgreSQL 17.11 `pg_dump --format=custom --no-owner` with ACL preservation, then `pg_restore --clean --if-exists --no-owner --exit-on-error` into database 34. Successful restore produces an empty `restore.log`.
- Ran the actual application recovery read and confirmation-fence check against the restored database. Owner sees `DEFINITIVELY_NOT_CREATED`, another owner sees `NOT_REQUESTED`, and confirmation cannot reuse the fenced original reference.
- Direct attempts to rewrite/delete the audit, reopen/delete the request, or reassign its owner all failed. Both triggers remained enabled; both tables retained RLS and no `PUBLIC`, `anon` or `authenticated` grants. All 42 migration checksums match repository files.
- The exact executed verification source is preserved as `restore-verifier-source.txt`; structured results are in `restore-verification.json`.
- Both disposable drill databases and the temporary dump were removed after verification. No hosted database, provider or customer data was accessed by this drill.

Focused backend tests: 25 passed (`focused-tests.log`). This includes recovery validation/origin/body-size tests, intake regressions and mismatched booking-type rejection. A preliminary direct test invocation inherited the connected Supabase configuration and produced six fixture 401 responses; the successful invocation used the same auth-environment removal as the repository's unit-test runner. No application authentication assertions were relaxed. The first restore verifier hit Prisma's unsupported native PostgreSQL `char` type when reading `pg_trigger`; the evidence query was corrected to cast the trigger-enabled field to text, then the complete verifier passed.

## Rollback dependency

Do not drop the recovery tables or deploy a confirmation handler that ignores their fences. Either roll forward or restore a fence-aware application build with the canonical schema and recorded decisions intact. Any restoration of older data requires write quiescence and explicit reconciliation of confirmations and decisions since that backup; this drill does not authorize losing an existing fence.

This is local application-schema/data restoration evidence. It does not establish hosted backup scheduling, production role restoration, point-in-time recovery, RPO/RTO, authenticated staging journeys or real-device acceptance.
