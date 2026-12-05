# Standalone internal Android pilot

The pilot build has package `co.za.nowww.app.pilot` and app name **nowww Pilot**.
It installs beside the production app and uses scheme `nowww-pilot`. Its unique internal test certificate
does not replace production signing and is not registered for verified app
links. Each fresh build creates a new test certificate; installing an update
with a different certificate requires removing the previous pilot installation.
Production and store builds keep their existing package, account and signing.

Push the reviewed candidate to a `release/android-pilot/<candidate>` branch to build and test that exact revision. The output is an internal APK under the pilot package ID. No store submission is triggered.

Alternatively, run **Actions → Internal Android pilot APK** after the reviewed mobile bootstrap
is deployed to `https://nowww.co.za`. The workflow installs both lockfiles,
uses the official Android SDK and Gradle distribution with its published
checksum, then builds ARM64 and emulator-compatible x86-64 Android. It requires no Expo login or production
signing credential. Existing Google/Firebase secrets are not downloaded.

The builder fetches only public Supabase client configuration from
`/api/mobile/config`, rejects privileged/expired/mismatched credentials, and
checks the authentication service accepts that public key. These values are
compiled into the native bundle without printing them. The builder works in a
temporary source copy, skips local environment files, disables dotenv loading,
and changes only that copy's pilot package/name/app-link verification settings.

The artifact contains `nowww-pilot.apk`, `SHA256SUMS` and `build-evidence.json`.
Verification checks APK signing, package identity, minimum SDK, embedded bundle,
intended API origin and actual embedded public auth bindings. It never includes
the signing keystore, provider credentials or Firebase files. Artifacts expire
after 14 days; retain the APK and checksum privately for the pilot.

The [completion record](BUILD_COMPLETION_STATUS.md) links the actual signed,
installed and launched APK. Verify the extracted archive before installation:

```sh
sha256sum -c SHA256SUMS
adb install nowww-pilot.apk
```

For an existing APK's runtime check, dispatch the workflow with `artifact_run_id`
set to its original run ID. It downloads that repository's artifact using the
scoped Actions token, checks its checksum and loads the original runtime
assertions. It never resets the checkout or exports credentials. Actual device
SDK is recorded; compiled targetSDK36 is preserved on compatible Android35.
The disposable runner frees unused SDK space before installation, then removes
Gradle caches and API36-only build components after APK verification and checks
for at least 10 GiB free before provisioning the Android35 emulator. Reserving
space only before compilation is insufficient: a later run had 4.8GB free but
needed 7.4GB for userdata. That failure occurred before app launch; reuse the
verified APK for runtime diagnosis rather than recompiling unchanged source.
Bootstrap
logs stay private; selected startup diagnostics are redacted.

The workflow also installs the actual APK on a compatible Android 35 emulator, cold starts
it in light and dark, verifies visible Home content and the rendered background
palette, and opens anonymous account, merchant, General and ride screens. It
requires the actual sign-in form and signed-out dashboard guards, without signing
in, creating actors or placing orders. Successful evidence records
`emulatorVerified: true` and anonymous Home screenshots. A runtime failure leaves
that field false and retains the already verified APK for diagnosis. It never
uploads raw logcat output or UI dumps. Emulator proof is separate from a signed-in
journey or a physical handset; `handsetVerified` stays false.

The native `+native-intent` hook adapts website `/track/<reference>` and
`/chat/<reference>` links to the corresponding query-based native screens in
both cold and warm launches. Existing native links/drafted route inputs survive;
malformed or foreign links return Home. The tracking and chat screens still
require the existing account's authorization. The internal profile remains
unverified for HTTPS app links, and never supplies its certificate to the
production association endpoint.

Local build from the repository root, when the SDK and required hosts are available:

```sh
npm run mobile:pilot:android
```

This requires Node 22, Java 17 and 21, Android SDK platform/build-tools 36,
NDK 27.1.12297006 and CMake 3.22.1. In the prepared cloud workspace, initialize
`/workspace/.nowww-cloud/env.sh` and `/workspace/.nowww-cloud/native-env.sh`.
The cloud's initial native attempt reached compilation but failed because its
proxy denied `repo.reactnative.dev`, the official artifact host reached by
Maven Central's redirect. GitHub builds use their own permitted network; a
saved cloud host requirement does not apply itself to the running instance.

Install on a compatible 64-bit ARM Android handset after verifying SHA256SUMS.
Allow the browser/file manager's installation prompt for this internal APK,
open **nowww Pilot**, and use an existing authorized account. Test sign-in
persistence, document/photo uploads, both themes, rider routing, merchant
preparation and General handovers against the documented approved test scope.
Do not create synthetic production actors or activate a merchant proposal.

This internal profile deliberately has no Firebase application configuration.
Closed-app native push remains unverified until the correct Expo/Firebase
project access and handset evidence are available. Background GPS, deep links,
and actual fulfilment also need device/participant evidence. Build success is
not a physical journey, verified payment, production signing or TRL 7.

## Isolated Android ride and push rehearsal

The existing production-origin diagnostic APK is not a staging candidate.
Set these inputs in a private shell or the authorized QA execution environment:

- `NOWWW_RIDE_PUSH_REHEARSAL=1`
- `NOWWW_PILOT_API_ORIGIN`: the exact HTTPS origin of the approved private NOWWW rehearsal deployment, without a path
- `NOWWW_STAGING_EXPO_PROJECT_ID`: the separate, pre-existing staging Expo project UUID
- `NOWWW_STAGING_FIREBASE_PROJECT`: the approved staging Firebase project ID
- `NOWWW_STAGING_FIREBASE_CONFIG`: local path to its Android client JSON (staging package `co.za.nowww.app.pilot`; never a service-account key)

From the repository root after `npm ci`, run:

```sh
npm run mobile:pilot:android -- --staging-preflight
```

This exits without Android tooling or an APK. It checks the staging input
shape, Firebase package/sender, private deployment mobile bootstrap, exact
approved staging Supabase origin, and unauthenticated public-key acceptance.
It does not use a protection bypass; if the deployment cannot answer the
two read-only requests from the chosen execution context, stop and obtain
the approved device-accessible staging route rather than substituting production.

Once preflight passes, install the locked mobile dependencies with
`npm --prefix mobile ci`, supply the Android SDK and JDK, and run the same
script without `--staging-preflight` to create the signed internal APK.
Use a fresh, private output directory via `NOWWW_PILOT_ARTIFACT_DIR` so a
prior artifact cannot be misidentified after a failed build.
Inspect the manifest and checksums before distribution. Staging does not
register production HTTPS app links or enable OTA updates. A pass does not
establish remote Expo/FCM credential validity, real Android launch, push
delivery/tap/receipt, or any money movement. Verify those independently with
the existing approved staging accounts and a physical test handset.
