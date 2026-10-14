# Build completion evidence

## 14 October continuation

The follow-up fixes refreshed web fare checkout using an older booking, deferred
web General GPS/actions crossing account changes, missing cancellation on native
merchant/General/ride mutations, and native document uploads/checklists crossing
accounts. Storage uses the selecting account's authorization; retired work cannot
report submission or replace another account's panels. Server payment, approval,
dispatch, pricing and handover contracts remain unchanged.

The owner's supplied EAS UUID is retained in app.json. Preflight now shares
Expo's actual dotenv context with config resolution, uses production files for
release profiles, rejects server keys there, and distinguishes a valid local
Firebase file from unverified EAS delivery/FCM/handset push. SDK57 owner binding
is optional when the existing project UUID is linked; remote ownership is still
unverified. See [MOBILE_BUILD.md](MOBILE_BUILD.md).

Integrated local CI passed both typechecks, lint, **1,541 unit tests** and the
production web build. Focused checks include 19 build-preflight, 27 actual native
helper and eight actual document-screen race/contract checks. The runtime/provider
boundaries in those checks are simulated. Completed native browser reruns passed
26 ride and 20 dashboard cases. Rebuilt web checks passed all 31 onboarding,
storefront and pilot journeys plus smoke9/9. Release/native artifact completion
is recorded after verification; the APK below belongs to the prior PR45 baseline
and does not include these new native changes.

Fresh 14 October production checks at the PR45 baseline found database/HTML/public
mobile config reachable, readiness BLOCKED, payment test mode, stalled operations
and push, two proposal stores and missing management bindings. The owner supplied
a real Firebase Android configuration for project no-c1a4a/package co.za.nowww.app;
it is retained locally and Git ignored. EAS upload, production signing, FCM,
handset/participant acceptance and the existing cron mismatch remain gates.

## PR45 baseline evidence

Release: [PR #45](https://github.com/perushen/nowww-enterprise/pull/45), following
deployed PR #44 (`8bfe6e1`). Canonical application: https://nowww.co.za.
Paystack approval remains pending; its credentials, modes and financial
recovery controls were not changed.

## Android artifact

[Download the verified pilot artifact](https://github.com/perushen/nowww-enterprise/actions/runs/38374326601/artifacts/11800064798)
from [successful runtime run 38374326601](https://github.com/perushen/nowww-enterprise/actions/runs/38374326601).
It contains `nowww-pilot.apk`, `SHA256SUMS`, `build-evidence.json` and anonymous
Home screenshots. Retention is 14 days; keep a private copy for the pilot.

- Package `co.za.nowww.app.pilot`; scheme `nowww-pilot`.
- APK source `790f9058e816366ccbded4eb1e1b0d4b707394a0`.
- APK SHA256 `7cdfc2e3a8fad1b2309878209d804c94ce1fea4729c5854c12dd80264e2106da`.
- ARM64/x86-64 compilation, internal signature, package/minimum SDK, embedded
  bundle, intended API/public auth bindings and upstream auth acceptance passed.
- Actual APK installation and launch passed on Android35, with both OS palettes,
  visible Home and anonymous account, merchant, General and rider screens.
  Cold/warm tracking links reached the sign-in guard in both themes.

The runtime retained the original assertions. Native application/config/assets/
lockfile trees match between APK source and release; later commits change
tooling/evidence. The wrapper records the actual device SDK. Initial emulator
failures occurred before app launch: default userdata needed 7.3GB with about
6GB free. Removing unused SDKs on the disposable runner resolved this.
Verified temporary build copies and private test keystores are now removed.

This internal certificate is separate from production/store signing. Emulator
proof does not establish handset sign-in persistence, real uploads, background
GPS, closed-app push, verified HTTPS links or staffed fulfilment. Firebase is
deliberately unconfigured in this profile. See [installation/UAT](INTERNAL_ANDROID_PILOT.md).

## Checks and journeys

Required PR CI, both typechecks, lint, **1,497 unit tests** and production web
build passed. PostgreSQL verification passed **46 integration tests** plus
107 domain, 22 lifecycle, 32 onboarding, 14 limiter and 42 RLS checks. Rebuilt
web checks passed 31 browser journeys and smoke9/9. Native checks passed
26 ride and 20 dashboard browser cases, all 18 mounts and Android Hermes export.
One intervening native browser CI run failed; fresh local and subsequent required
CI passed all 20 cases. Fixed case-name annotations now expose future failures.

Browser/database fixtures explicitly simulate account/provider boundaries. They
cover registration review/retry, catalogues in both themes, preparation, approval
and expiry guards, account changes, stale replies, lost updates, correct code
rules, signed-fare review and checkout retry. They create no production actors
and do not prove a paid or physical journey.

## Remaining access and operational gates

Actual [provider diagnostic 38360695315](https://github.com/perushen/nowww-enterprise/actions/runs/38360695315)
found all eleven selected Expo/Firebase/Vercel/Supabase management bindings
unavailable to its job. Connect existing projects securely; accounts are not
assumed absent. Public mobile auth works independently of management access.

The source scheduler selects operations plus push every five minutes. Actual
[canonical-production run 38362262432](https://github.com/perushen/nowww-enterprise/actions/runs/38362262432)
returned **401 / `token_mismatch` for both**. Align Actions `NOWWW_CRON_SECRET`
with the existing deployment's `CRON_SECRET` through secure settings. Require
both HTTP200 results and two natural heartbeat advances with zero operations
errors. Cadence is blocked; retain the existing WhatsApp and financial recovery
owners. See [OPS.md](OPS.md).

Both stores remain proposals. Existing merchant/operator sessions, actual
agreement/documents/stock/prices/photos, shop-door pin, approved General, handset
and staffed collection/delivery or ride evidence remain required. GET-only
merchant audit and live preflight return `BLOCKED`; see
[merchant acceptance](MERCHANT_ACCEPTANCE.md) and [PILOT.md](PILOT.md).
Production Android association returns JSON404 until the actual production
certificate binding exists. No internal certificate is substituted. Real
provider verification, settlement and operational demonstration remain TRL7 gates.

Cloud startup, targeted network destinations and secure missing-binding
requirements are saved in the environment draft. Saving does not activate or
publish it. Review/save and publish through environment settings for reuse.
