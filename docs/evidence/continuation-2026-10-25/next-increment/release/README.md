# Corrected recovery increment: hosted staging evidence

Candidate source: `670127ea1dd00b77a4fedc5f331e0bcb4f592048`.

Automatic Vercel preview `dpl_916cvByNFDDL6Fecr6LNVyNCJwej` is READY. The stable branch alias points to this exact source/deployment. All14 owned preview-branch binding names are present in the deployment environment metadata.

## Database verification

SELECT-only Management queries targeted staging `zrjnxfwehbitqwzerwli`; production was excluded. The actual Management connection was `supabase_read_only_user`.

- All43 remote migration names/checksums match the canonical source files, with finished, non-rolled-back history.
- Core tables and both new TransportRecoveryRequest/TransportRecoveryDecision tables belong to the restricted application role. Both new tables have RLS enabled and deny browser-role SELECT/INSERT/UPDATE/DELETE/TRUNCATE.
- The three recovery triggers are enabled, use the expected tables/events/update columns and invoker functions, and have the expected restricted owner. Actual function bodies exactly match their canonical migration SQL.
- The restricted login remains non-superuser, NOINHERIT, NOCREATEDB, NOCREATEROLE, NOREPLICATION and NOBYPASSRLS.

No verifier migration, grant, fixture, worker or financial operation ran. The initial verifier compared a PostgreSQL array's text encoding against a JSON list and failed its local comparison. That result is preserved. The SELECT projection was corrected to array_to_json; the same exact column assertions then passed. No database or application change resolved that verifier formatting issue.

## Actual HTTP smoke

The exact protected preview returned:

| Request | Result |
|---|---|
| `/api/health` | HTTP200, ok=true, db=up |
| `/`, `/agent`, `/explore/grocery` | Branded HTTP200 HTML |
| `/api/vendors`, `/api/admin/system-health` | App JSON401, no-store |
| `/api/transport/recovery`, `/api/customer/bookings`, `/api/admin/transport-recovery` | App JSON401, no-store |

The quote/cron missing-configuration blockers remain absent. Health still reports BLOCKED because payment/webhook credentials are absent and the recovery sweep has never run. No provider or worker setting was changed or invoked.

A single preview-alias-only share token with maximum600-second lifetime enabled these authorized read-only requests. Token and credential URL remained outside Git/chat. The exact newly created entry was revoked in finally; final alias entry count is zero. Project/global/production protection was preserved. No browser trust change occurred.

These results establish HTTP serving, actual runtime DB connectivity, metadata integrity and unauthenticated boundaries. They do not demonstrate authenticated customer/operator recovery journeys, customer/merchant/driver role journeys, physical devices, worker cadence or payments. The staging GoTrue cloud-network publication and strict Chrome CA boundary remain unresolved external access gates.

## CI and retained candidate failure

Exact-source [CI40175844033](https://github.com/perushen/nowww-enterprise/actions/runs/40175844033) completed **SUCCESS** for `670127ea1dd00b77a4fedc5f331e0bcb4f592048`: web, database and mobile jobs all passed. `ci-final.json` records the completed result; earlier pending snapshots remain historical. The final report-only commit does not change any manifested application input.

Initial candidate `a5b8d5f8b3161668c52f1dc5412d0d07121f2086` failed database schema agreement and was not accepted. Its run was subsequently cancelled overall, with the database failure retained under candidate-a5b8d5f8b316/. The corrected source explicitly maps the Prisma relation to the existing FK name; committed migration files were preserved.

Evidence: deployment-discovery.json, hosted-schema-select-verification.json, temporary-preview-runtime-smoke.json, ci-status.json, credential-scan.json and retained failure files. No application source was edited by this verification workstream.
