# Isolated staging release evidence

## Current hosted result

Source `5e1e418865de45b2e72da4dc86dd1b55cff4af05` is READY in existing Vercel preview deployment `dpl_CbY8dpSZceA8rEVDx2tFhUQ6o2Ua`. The stable preview alias is verified by the Vercel API to point to that exact deployment:

`https://nowww-enterprise-git-codex-paid-p-d4cca3-om3gaholdings-projects.vercel.app`

Existing Supabase project `zrjnxfwehbitqwzerwli` remains on the free plan with no selected addons. Production `aqqpyfntmpjvonyfaimy` was excluded from all writes. No new paid infrastructure, provider change, financial transaction, synthetic account, merchant fixture or live service opening occurred.

- Hosted verified-TLS pg preflight authenticated the owned role, database postgres and read-only transaction. Its verified peer chain matched the pinned Supabase 2021 root.
- Canonical installed Prisma migrate deploy applied all 41 repository migrations. Management SELECT-only verification independently matched every remote migration name/checksum to the canonical files.
- The 43 Prisma application tables belong to the restricted login. Six designated private tables have RLS enabled. No anon/authenticated SELECT, INSERT, UPDATE, DELETE or TRUNCATE privilege exists on any role-owned application table.
- Canonical Supabase001–005 were applied through the official Management migration API. The separate profiles table has RLS; identity helpers deny anon execution and permit authenticated execution. The onboarding document bucket is private; product images use the canonical public bucket and policies.
- Stage Auth site URL and redirect list changed from localhost/empty to the stable preview origin and its paths. The actual callback is `/api/auth/callback`. Existing redirect entries were preserved; signup, confirmation, anonymous access and all other auth settings stayed unchanged.

## Actual application runtime smoke

Vercel Authentication protects this preview. Anonymous API requests receive edge401; anonymous page redirects reach the Vercel login boundary. Protection remained enabled.

For authorized read-only verification, a short-lived access entry was created on this single preview alias using the official alias API. The initial automation-header attempt did not authenticate this share-link token; that entry was revoked. A fresh alias share-link query with an in-memory cookie jar reached the app. Its token was also revoked immediately after verification. Final alias access entries are zero; project/global protection and other aliases stayed unchanged. No token or credential URL appears in these evidence files.

The actual serverless `/api/health` returned HTTP200, `ok=true` and `db=up`, verifying application runtime connectivity through the pinned pg TLS configuration. Home and grocery Explore returned branded HTTP200 HTML. The protected vendor and admin health APIs returned app401, preserving authorization. A guessed `/noah` URL returned404; the source's actual Noah route is `/agent`, so this is an invalid probe, not evidence of a broken Noah navigation link. No hosted Noah interaction is claimed.

The measured 5e1e418 runtime health reports BLOCKED: no checkout credential, missing NOAH_QUOTE_SECRET, missing CRON_SECRET and no payment webhook credential. After that measurement, fresh strong stage-only quote/cron secrets were generated securely and added as sensitive preview-branch settings; the next Git-triggered deployment will consume them. No worker was invoked and no scheduler cadence is claimed. Payment credentials remain absent. With no configured provider selection, health reports the existing default stripe/unset; this setup did not switch the payment provider. Workers, authenticated actor journeys, messages, push, commerce completion and physical devices have not been demonstrated by this workstream.

Browser rendering is a separate gate: root's strict Chromium attempt failed at ERR_CERT_AUTHORITY_INVALID before app render. No TLS exception, persistent browser trust mutation or screenshot acceptance is claimed. Direct cloud access to the staging GoTrue hostname remains dependent on applying the saved environment network draft.

## Scope and credential handling

The unique database role is `nowww_preview_20261025_a19b0472`: LOGIN with NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOINHERIT, NOREPLICATION and NOBYPASSRLS. It has CONNECT/CREATE on postgres and USAGE/CREATE on public. Database CREATE is needed by a canonical migration that creates the legacy schema. Its new-role default table ACLs are private. Fourteen Vercel bindings now target only preview branch `codex/paid-pilot-experience`; DATABASE_URL, NOAH_QUOTE_SECRET and CRON_SECRET are sensitive. Existing other-branch/production settings and global build settings remained unchanged. Payment, transfers, transport approval and parcel opening remain disabled.

Generated credentials and revoked temporary token material remain in ignored mode600 files outside Git. No privileged service-role credential was copied into the preview. No Prisma history was manually inserted, no DB reset occurred and no global build override was used.

## Strict TLS repair and retained failures

The first role-creation transaction rolled back on cross-role ALTER DEFAULT PRIVILEGES permissions. That unnecessary statement was removed; no managed defaults were altered. Both failure and successful minimal role metadata are retained.

First source `141f9bfaeb79d4e473714d9f3626e14bbc447fc3` failed its canonical build with P1011 before any app DDL because strict TLS lacked the Supabase root CA. That failure and the fresh-zero-schema observation are retained.

Supabase publishes its production root certificates in official CLI source at pinned commit `466485003e9fc4a3c15bf80b5369fddba65c2846`. Normal approved GitHub access retrieved the publisher artifacts; no blocked-host relay was used. Artifact hashes, X509 fingerprints and validity appear in pinned-ca-provenance.json. The runtime embeds both production roots. Exact isolated staging context/DSN validation precedes explicit CA, certificate and hostname verification; non-staging behavior is preserved. Because Prisma accepts one root, the verified read-only preflight selects the cryptographic issuer, then supplies that single pinned root in an owned mode600 temporary file. Cleanup runs on success/failure. Global trust settings are unchanged.

Local targeted TLS/guard tests passed13/13, along with typecheck, targeted lint and diff check. Independent QA found no material issue. Root's full-suite/build/database results are recorded separately; these local checks are distinguished from the hosted evidence above.

Next action: let the final Git-triggered preview consume the two new sensitive bindings, establish permitted payment configuration and protected staging actor accounts, apply the pending GoTrue network configuration, then execute authenticated customer/merchant/driver/operator browser and device journeys. Production publication and financial operations remain outside this staging evidence.
