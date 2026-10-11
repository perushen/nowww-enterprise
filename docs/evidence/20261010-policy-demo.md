# Policy safety and demo preparation — 10 October 2026 SAST

Baseline source: `4122fe4cd15874628d2afd4b4df27153d1b64edd`, unmerged PR34. Release verdict: **NO-GO — BLOCKERS REMAIN**. Full CI for these new source changes is **PENDING**; previously verified source340 CI is historical evidence, not coverage for this package.

## Implemented and independently reviewed

The legacy Supabase policy workflow interpolated confirmation data into shell code with Production database credentials available. Its replacement validates manual input using Node built-ins before selecting credentials; defaults to staging/status; restricts Production to main; requires exact target-specific apply confirmation; installs dependencies without database credentials or lifecycle scripts; and uses environment-scoped DIRECT_URL with separately configured host/database/user identity. The shared connection guard rejects ambiguous/pooler/query override paths and enforces strict certificate validation. No dispatch values become executable shell code and no provider error text is printed.

Status executes checks inside a repeatable read-only transaction and exits nonzero on reported drift. Apply takes a transaction-scoped advisory lock, applies the fixed repository SQL, checks results and commits together; SQL/check failure rolls back the whole change. A valid single self-test marker is mandatory. Original apply and check SQL are byte-identical to baseline: blob `b8141ee3c7d8ecb6e5979fe9953b922530cd83b1` and `0189189a89d8e2cf2f52333a47fa9639ef862e7f` respectively.

Existing named-policy/grant/storage checks do **not** verify every policy predicate or detect every additional permissive policy. Actual hosted role-based read/write/cross-tenant/storage tests remain separate release gates. Database-owner powers and environment protections remain unverified.

The new `demo:prepare` command creates private pending manifest/journey/readme forms outside the repository. It rejects existing directories, repository/symlink-alias destinations, credential-bearing or non-origin URLs, known Production hosts (including trailing DNS dots), unknown scope and non-exact SHA. It performs no network/database/customer/provider operation; deployment, merchant consent, money and reviewed proof remain unverified. Directory/file modes are 0700/0600. The full scope is default; reduced web scope still needs independently recorded founder approval. Existing acceptance checks are reused; no TRL is automatically certified.

[Pilot rehearsal and video capture protocol](../../NOWWW_DEMO_REHEARSAL.md) provides the 18-step capture and three-minute editing plan. No video or operational journey has been recorded. Approved visuals/copy and existing SQL history are unchanged.

## Executed checks

Root ran the combined suites: **93 passed, 0 failed, 0 skipped** — 46 existing migration regressions, 32 policy tests and 15 demo acceptance/preparation tests. Counts overlap the full application suite and must not be added to its eventual count. Policy implementation was independently reviewed and its 78 policy/migration tests rerun. Demo review found a trailing-DNS-dot Production-host comparison bypass; root corrected it and included explicit refusal cases.

Strict scoped TypeScript is run using the project's esnext/dom library settings; ESLint checks all new scripts/tests. The first root command supplied only ES2020 libraries and correctly failed on replaceAll in the PostgreSQL test; the corrected scoped command uses the project's actual esnext library. No whole-app local build/typecheck is claimed from selectively restored source.

Seven actual PostgreSQL policy cases automatically join the existing CI wildcard: unconfigured read-only status, committed/repeated apply, read-only transaction characteristics, refused status writes, detected privacy/grant/RLS drift, verification rollback and post-apply SQL-error rollback. **They have not executed locally** because PostgreSQL binaries are unavailable. Exact-source CI is required before recording them as verified.

## External blockers and evidence limits

Vercel Preview was freshly inspected on 10 October and contains no environment variables. Supabase sign-in reached Google authentication, which automatic approval review blocked as a separate destination requiring explicit authorisation. No staging database access, hosted status/apply, credential transmission, live charge, customer message or production deployment occurred.

[Independent dependency reachability](20261010-dependency-reachability.json) covers source4122 static imports and inspected installed runtime/tooling code. It supports tooling-path classification, not absence of public exploitation in the deployed bundle. **Nine high/four moderate package entries remain unresolved**; there is no approved risk acceptance.

Merchant consent and verified catalogue, service/stock controls, actual Paystack sandbox receipt/refund/reconciliation, role sessions, physical delivery, security/performance/alerts/restore and staffed support remain required. This package neither closes those gaps nor declares TRL6 VERIFIED, TRL7 PILOT READY or TRL7 DEMONSTRATED.
