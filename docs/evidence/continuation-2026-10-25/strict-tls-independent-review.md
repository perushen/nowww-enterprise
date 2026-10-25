# Independent strict-TLS staging review

25 October 2026 SAST. This supersedes the TLS/CLI implementation details of the earlier six-group preview-hook review while preserving that historical result. The lead reported a real preview Prisma P1011/self-signed-chain failure before application DDL; this independent review did not reproduce that hosted failure or perform a hosted migration.

## Current reviewed source

Reviewed `lib/prisma.ts`, the new source-bound staging target, pinned CA and runtime TLS modules, `scripts/prepare-preview-database.mjs`, the new read-only TLS inspection child, both targeted test files and the package build hook. Exact nine-file manifest and raw artifact hashes: [strict-tls-independent-review.json](strict-tls-independent-review.json).

The publisher's production roots are embedded from Supabase CLI commit `466485003e9fc4a3c15bf80b5369fddba65c2846`, with pinned SHA-256 values:

- 2021 production root: `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`.
- 2025 production root: `5865d2b26f6128e5795a13ae58b6543599bdb82d808f7f62e3c9a8d7e8527970`.

These are public publisher trust anchors, not a private key or an untrusted peer certificate promoted into trust. This reviewer did not repeat their network retrieval, use an unapproved host relay or change global CA trust. Tests independently check the pinned hashes, X.509 CA/self-signature properties and current validity.

## Executed checks

`node --import tsx --test tests/preview-database-migration.mts tests/staging-database-tls.mts`: **13/13 passed**, zero failed/skipped, exit 0. All nine manifested files remained unchanged through the final run. A preceding type-only environment JSDoc correction is outside the final run's unchanged manifest and does not alter runtime logic.

The tests use the **actual installed pg ConnectionParameters parser**, not just the intended input object: its resulting TLS configuration retains the pinned two-root CA bundle, `rejectUnauthorized=true` and the expected server name, host and port. No database connection is opened by this assertion.

Additional independent probes passed ten runtime denial cases involving Unicode/casing/context and SSL-query overrides. An unrelated public CA is rejected by root matching. An in-memory module clone with a corrupted pinned expected hash is rejected by the CA integrity check; source files are untouched. These probes opened no hosted connections.

## Security and correctness assessment

- Ordinary non-staging connections preserve their previous configuration. A staging marker, migration flag or recognizable staging DSN instead requires the exact reviewed preview/project/repository/branch/host/role/database context; production or malformed staging context fails closed.
- The incoming staging URL must contain only `sslmode=verify-full`. After full validation, runtime options remove that URL parameter and supply the pinned CA/strict TLS options explicitly. This order is necessary: installed pg parses `connectionString` over sibling options and otherwise replaces the CA object. Parent process configuration is not rewritten.
- Runtime trust is limited to the two pinned provider roots for this specific target. There is no `rejectUnauthorized=false`, global trust replacement or TLS bypass.
- The Prisma native connector's single-certificate behavior is handled by a separate bounded pg preflight. After a strict, authenticated and authorized TLS connection, it walks a bounded/deduplicated peer chain and matches an issuer by **actual certificate signature**, distinguishing the roots despite their identical subject names.
- That same preflight executes `BEGIN TRANSACTION READ ONLY`, verifies exact database/current role and `transaction_read_only=on`, then commits. Its captured output contains only reviewed metadata and the matched anchor hash. Invalid/failed proof prevents migration.
- Only the matching pinned root is written to a fresh owned temporary CA file with mode 0600 for the canonical Prisma CLI. The child URL keeps `sslmode=require&sslaccept=strict` and supplies that CA. File cleanup runs in `finally` on success and failure; neither the runtime DSN nor trust settings are globally replaced.
- Connect/query/preflight/migration waits are bounded. Failed preflight or migration stops the build without an automatic retry. The build flag remains off by default, and no Vercel global build-command override is introduced.

No material defect was found within these inspected and executed boundaries. The final positive hook tests control process execution; they do **not** prove actual hosted TLS, role privileges, migration application, Next runtime connectivity or isolated authentication. Those remain the lead's subsequent deployment/metadata checks against the exact source artifact. A successful local parser/root-selection test must not be reported as a successful hosted migration or production release.
