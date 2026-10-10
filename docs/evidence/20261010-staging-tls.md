# Staging TLS remediation — 10 October 2026

Verdict: NO-GO — BLOCKERS REMAIN. No hosted transaction or TRL gate is established by this change.

## Observed blocker

Read-only staging migration status run 38054692178 at source cea9e4bffbaaa3c7dde4b3f8379b8d77112a87ce failed with the fixed TLS certificate-validation diagnostic. It did not establish database authentication or migration history and performed no schema deployment. DIRECT_URL secret presence was verified only by GitHub metadata, never by reading its value.

## Verified trust source

Supabase official Studio SSLConfiguration.tsx uses the certificate URL from apps/studio/hooks/custom-content/custom-content.json. The production dashboard resolves https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt. Root independently fetched both official source files, retrieved the certificate over validated HTTPS, and checked CA status, current validity and self-signature. PEM SHA-256: 700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7. Certificate fingerprint SHA-256: 80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA. Valid 28 April 2021 through 26 April 2031. The public PEM was saved as MIGRATION_DB_CA_CERT only in the branch-restricted staging GitHub environment (23952677115), observed 15:20 SAST. No credential value was inspected or replaced.

## Implementation and local evidence

Shared helper validates one bounded current PEM CA, refuses keys/leaf/bundles/junk, retains rejectUnauthorized:true and default hostname verification, creates a private 0700 directory/0600 certificate for Prisma sslcert, and cleans it in finally. Independently validated URI parameters still cannot supply certificate paths. Both migration and policy runners use this helper; no SQL or migration was changed. Prisma remains sslmode=require and sslaccept=strict. Pinned native Prisma source confirms strict certificate and hostname validation.

Root local combined migration, policy and TLS suite: 90/90 passed, zero failures/skips; scoped TypeScript and ESLint passed. Tests perform real disposable loopback TLS handshakes: matching CA/hostname succeeds; untrusted server and wrong hostname fail. Controlled clock checks reject certificates outside their validity window. Independent reviewer passed 89/89 before the additional clock test and found no blocking defect. These are source/TLS tests, not a hosted journey.

Previous source cea9e4b CI run 38054631464 passed web build/typecheck/lint (zero errors, three existing warnings), 1568 unit tests, database job and mobile job. This does not certify the new TLS source; new CI and a read-only hosted retry are required.

## Pending acceptance

Run candidate-branch migration status against staging and record the actual authentication/history result. Only after verified fresh empty application schema, reviewed source and passing checks may isolated staging deploy proceed. Prisma strict CA trust and schema agreement must be observed on the actual provider. Policy apply/status, preview runtime configuration and the 18-step sandbox commerce rehearsal remain outstanding. Never weaken TLS or infer payment/delivery readiness from connectivity.
