# Independent preview migration-hook review

25 October 2026 SAST. Independent source review and targeted local execution of `scripts/prepare-preview-database.mjs`, `tests/preview-database-migration.mts`, the package build hook, `prisma.config.ts` and the runtime Prisma adapter. Source hashes, log hash and outcomes: [review JSON](preview-migration-independent-review.json).

## Executed checks

`node --import tsx --test tests/preview-database-migration.mts`: **6/6 groups passed**, zero failed/skipped, exit 0. Process execution is controlled by the test callback; these groups do not contact a database or perform hosted migration.

An additional independent local probe passed **11/11 denial cases**: deployment-context exact casing/newline and Unicode confusables, fullwidth enable flag, confusable database role, invalid percent-encoded credential, query host override, TLS parameter casing/value injection and a Unicode hostname suffix. No real migration process was spawned. These are bounded probes, not a claim of exhaustive URL-parser or platform security coverage.

## Findings

- Off by default: unset/empty/`false` returns before reading `DATABASE_URL` or resolving/spawning the CLI. Invalid nonempty flags fail closed.
- The enabled path requires the exact reviewed Vercel project, preview environment, repository owner/name, branch and staging project ref. A production/default branch or another project cannot use this enabled path.
- Database selection additionally pins the staging session-pooler host, explicit port 5432, database `postgres` and unique intended project-qualified role. Production ref, another role, transaction-pooler port, URL fragments or ambiguous/extra connection parameters fail before spawning.
- The only accepted runtime query is `sslmode=verify-full`. The script creates a child-only Prisma-engine URL using `sslmode=require&sslaccept=strict`; the application retains its original certificate-verifying pg URL. Proxy and CA environment are preserved. Neither TLS verification nor private-table ownership/role guards were loosened by this review.
- CLI selection resolves the installed Prisma package manifest's declared executable; it does not invoke a JavaScript API/type export or shell-interpolated command. Only `migrate deploy` against the committed schema is spawned. Nonzero exit, signal or spawn exception stops the build without an automatic retry; caught exception text is not relayed.
- `prisma.config.ts` reads the child `DATABASE_URL`; the runtime adapter reads the original process URL. The package build hook precedes generation/build, while ordinary builds remain no-op unless the explicitly gated flag is true.

No material defect was found within this source/test boundary. The guard is a narrowly scoped staging build step, not authorization for a production migration, global Vercel setting change, database reset, paid plan or arbitrary role change.

## Remaining evidence boundary

The implementer reports a restricted-role 41-migration rehearsal; this independent pass did not repeat it or create a role. Actual hosted creation/privileges of the unique NOBYPASSRLS role, branch-only bindings, certificate-valid connectivity, table ownership/private RLS and the exact Vercel build/deployed source must still be recorded by the release lead. A stubbed successful spawn does not prove those external facts. No hosted database mutation, credential retrieval or financial activation was performed by this reviewer.

## Subsequent strict-TLS correction

The hook and runtime TLS implementation subsequently changed after an actual hosted certificate-chain failure. The six-group result above remains historical. [The current independent strict-TLS review](strict-tls-independent-review.md) records 13 passing targeted checks, pinned publisher roots, actual pg parser assertions, a read-only authenticated preflight and single-root selection for the Prisma engine. Its exact source manifest and boundaries supersede the earlier TLS/child setup details; it still does not establish hosted deployment success.
