# Staging connection checks — 10 October 2026

## Latest hosted check — 10 October 2026, 15:51 SAST

**BLOCKED: malformed staging DIRECT_URL; database connection was not attempted.** Founder reports resetting the separate staging database password and updating GitHub. Root verified only the staging secret's saved metadata timestamp, 2026-10-10T13:48:21Z. Read-only run [38056364976 attempt 3](https://github.com/perushen/nowww-enterprise/actions/runs/38056364976/job/114228321578), exact reviewed source `7427dfe890791beb4ac505b98863592d84086707`, failed at 13:51:41.4696182Z with fixed diagnostic `DIRECT_URL must be a valid PostgreSQL URI.` Request validation job114228322344 passed. Root and independent reviewer verified the fresh job114228321578 and canonical completion13:51:44Z.

Replace the staging secret with the **entire connection URI**, not just a password or a .env assignment:

```text
postgresql://postgres.zrjnxfwehbitqwzerwli:ENCODED_PASSWORD@aws-1-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require
```

Replace ENCODED_PASSWORD privately with the original staging database password URL-encoded exactly once. Save only the URI, without quotes, DIRECT_URL=, export commands or additional text. Exact destination: [GitHub staging environment](https://github.com/perushen/nowww-enterprise/settings/environments/23952677115/edit) → Environment secrets → Edit DIRECT_URL. Never send credentials into chat. The stored contents were not inspected; a password-only value is a possible cause, not an established fact. Another password reset is unnecessary to address URI parsing.

No TLS/authentication/history/migration was reached in attempt3. The earlier attempt2 at13:47:03Z rejected authentication before this latest secret update. That single unchanged-secret retry was justified by newly checked [official Supavisor post-rotation cache guidance](https://supabase.com/docs/guides/troubleshooting/supavisor-error-password-authentication-failed-after-password-rotation); caching was never diagnosed and does not explain attempt3's local parsing failure.

Next gate: successful read-only status showing fresh=true/0applied/35pending before conditional isolated staging deployment. Data API grants review remains required before fixtures/application use. No schema change, production deployment, live charge or customer message occurred. NO-GO and all TRL verification limits remain unchanged.

## Earlier checks and custody

Attempt1: secret metadata13:33:42Z; database job114225634347 rejected authentication13:37:03Z; request validation114225608090 passed. Attempt2: database job114227447340 rejected authentication13:47:03Z, before newly saved secret13:48:21Z. Attempt3 is the current authoritative outcome, a URI parsing failure before any provider contact. No attempt inspected hosted migration history or applied migrations.

Canonical source remains7427dfe890791beb4ac505b98863592d84086707, staging/status/blank confirmation. CI38055918288 passed that source; runtime e94e79257a25b62d17cc09d0a7b21aab28a52bf2's separate complete CI evidence remains in 20261010-staging-tls.md. Documentation descendants are not represented as separately runtime-tested releases.

Independent migration review inspected all35 exact committed SQL files (75,262bytes); local recovered files have one extra LF and must not be republished or used for authoritative checksums. Isolated staging deployment remains conditional on actual empty-history evidence. Most Prisma tables lack RLS; inspect actual Data API grants before data/traffic. No raw provider diagnostic, credential value or customer data was exposed.
