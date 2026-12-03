# Document-expiry evidence

Source base: `08a5e8f660ceb4c960915299dd600f5c36eeeedd`. The integration commit contains this report and the 545-file application manifest. Final local build: `n75PClLzyMyJRTplXBo6I`. Verification ran on 18 October and evidence packaging continued on 19 October 2026 UTC; exact execution timestamps are included where available.

Fresh local results: 1,828 unit tests, 131 PostgreSQL integration tests, 217 existing database assertions, both typechecks, lint and production build passed. All 38 migrations applied; the 36 → 38 upgrade passed three checks and the 39-table backup/restore passed four. Disposable drill databases and synthetic roles/fixtures were removed.

The browser regression cohort retains its own build ID. It covers 100 controlled web groups, 26 native-component groups and two actual browser → Next → PostgreSQL discovery groups. A further 22 expiry and 10 operations-account groups passed against the final build. Their JSON reports distinguish controlled identities/HTTP, compiled-client transport and actual database access. None proves a hosted account, provider, background handset delivery or operational pilot.

The four compiled approval-client groups record protected HTTP 503 responses and intercept only the prerendered document transport to exercise the built Next router. They do not bypass or verify hosted authentication. RLS acceptance uses an actual restricted PostgreSQL role to test forbidden reads, forged review updates, deletion and insertion, including accidental CRUD grants; the privileged server path remains functional. Hosted runtime ownership/BYPASSRLS and permissions must be checked before release.

`verification-summary.json` records corrected failures and remaining gates. Logs and protected raw database dumps remain outside Git under `/workspace/.nowww-cloud/document-expiry/`. Existing evidence in `../web-completion/` is preserved as historical. Use PR #52's exact-head checks for remote CI/deployment status; a deployment badge alone is not a hosted journey.
