# Staging connection checks — 10 October 2026

## Latest hosted check — 10 October 2026, 16:15 SAST

**BLOCKED: staging password authentication rejected.** URI parsing is now corrected. Root inspected only DIRECT_URL saved metadata (2026-10-10T14:06:14Z) in the restricted staging environment; the credential value was never accessed. Read-only run38056364976 attempt4 at source7427dfe890791beb4ac505b98863592d84086707 reached authentication and failed14:08:18Z (database job114231413222; validation114231414062 passed).

A small independently reviewed diagnostic improvement was implemented in `scripts/migration-safety.mjs` and `tests/migration-safety.mts`, exact commit `efd6c76ee8e1e4e19cec34ddf9b66ce806e0d736`. Password rejection (28P01) and broader authentication/access rejection (28000) now produce separate fixed, redacted messages. No connection validation, TLS, workflow, SQL or migration behavior changed. Local91/91 migration/policy/TLS tests and scoped ESLint passed. Full CI [38058693651](https://github.com/perushen/nowww-enterprise/actions/runs/38058693651) completed successfully for exact efd source. Prior documentation CI38057524528 passed exact d82 source. No new full-suite test counts are inferred from these CI verdicts.

The single new read-only diagnostic run [38058817377](https://github.com/perushen/nowww-enterprise/actions/runs/38058817377/job/114232718536), sourceefd, staging/status/blank confirmation, failed at14:15:11.0191482Z with `Database password authentication was rejected`. Validation114232697560 passed; database job114232718536 failed; canonical completion14:15:13Z independently verified. No hosted migration history or schema agreement was verified; no migrations ran. This outcome identifies the provider's password-rejection class without proving whether the cause is original password, incorrect encoding or provider credential cache.

Minimum private founder action: build the entire URI from the **original** password most recently set for separate `nowww-staging` project `zrjnxfwehbitqwzerwli`, encode only that password once, and save the entire URI as the existing staging DIRECT_URL secret. The delivered standalone `NOWWW_Staging_URL_Helper.html` performs this locally with fixed verified identity, no network/storage APIs and restrictive CSP. Download/open locally, enter original password, Build URL, Copy complete URL, then [GitHub staging settings](https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit) → Edit DIRECT_URL → Value → Save. Helper independently tested with synthetic reserved characters, Unicode and literal percent encodings; empty/stale output, invalid character and page-exit clearing verified. Never enter credentials in chat or an online encoder. A copied URL remains in clipboard until replaced.

```text
postgresql://postgres.zrjnxfwehbitqwzerwli:ENCODED_PASSWORD@aws-1-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require
```

No further unchanged-secret retry is planned. Successful read-only status showing fresh=true/0applied/35pending remains required before conditional isolated staging migrations; Data API grant review remains required before fixtures/application use. Preview configuration, hosted sandbox lifecycle and real pilot evidence remain outstanding. NO-GO; TRL6 VERIFIED, TRL7 PILOT READY and TRL7 DEMONSTRATED are not established.

## Earlier checks and custody

Attempt1: secret metadata13:33:42Z; database job114225634347 rejected authentication13:37:03Z; request validation114225608090 passed. Attempt2: database job114227447340 rejected authentication13:47:03Z, before newly saved secret13:48:21Z. Attempt3 failed URI parsing before any provider contact; its old blocker is superseded by the latest password-authentication result above. No attempt inspected hosted migration history or applied migrations.

These earlier attempts used7427dfe890791beb4ac505b98863592d84086707, staging/status/blank confirmation. CI38055918288 passed that source; runtime e94e79257a25b62d17cc09d0a7b21aab28a52bf2's separate complete CI evidence remains in 20261010-staging-tls.md. Documentation descendants are not represented as separately runtime-tested releases.

Independent migration review inspected all35 exact committed SQL files (75,262bytes); local recovered files have one extra LF and must not be republished or used for authoritative checksums. Isolated staging deployment remains conditional on actual empty-history evidence. Most Prisma tables lack RLS; inspect actual Data API grants before data/traffic. No raw provider diagnostic, credential value or customer data was exposed.
