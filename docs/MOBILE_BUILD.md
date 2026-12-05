# Getting the app onto a real phone

The app renders — `npm run smoke:screens` opens all eighteen screens in a
browser and they all come up. That is the floor. A browser does not run the
secure store, the document picker, notifications, background location or
maps, and those are exactly the parts that fail on hardware. Nothing below is
proven until a build is in someone's hand.

## What was wrong before this, and is now fixed

- **Both build profiles pointed at `nowww-enterprise.vercel.app`**, not at
  `nowww.co.za`. The app would have talked to a host that is not the canonical
  one, while every link the platform sends, the Supabase redirect allow-list
  and the Paystack webhook all name the apex.
- **Android app links listed only `www.nowww.co.za`.** The apex was missing,
  so a link to `https://nowww.co.za/track/...` — which is the form customers
  actually receive — opened a browser instead of the app.

Both corrected. `npm run preflight:build` now checks these in seconds rather
than after a ten-minute queue.

## Before the first build

    cd mobile
    npm run preflight:build          # or: npm run preflight:build production

It exits non-zero on blocking configuration checks it can observe. EAS account
access, signing credentials, remote variables and device behavior need separate
verification; a passing local check does not establish them.

Configuration must be checked both where the build is queued and in the EAS
environment that supplies its variables. An unset variable in this cloud
workspace does not establish that it is absent on EAS.

### EAS project id

    npx eas-cli whoami
    npx eas-cli project:info

The owner supplied existing project `153effdb-7222-468e-a3cb-2d5c18ab2bbc`, now
retained in `app.json` under `extra.eas.projectId`. Dynamic config preserves that
binding and allows an explicit `EAS_PROJECT_ID` override. Reuse and verify this
project before creating anything. EAS checks the UUID, remote slug and any
configured owner before queueing; local config resolution does not prove access.
SDK57 does not require `EXPO_OWNER` when a linked UUID is available. Keep it
unset until the actual account/organisation is verified; a project name is not
an owner name. A CI/cloud task authenticates through `EXPO_TOKEN`, supplied
securely in environment settings.

Preflight loads the same Expo dotenv context used by the selected bundle:
release preview/production profiles default to production files, and resolved
development clients use development files. Explicit shell/profile values take
precedence, including explicit empty profile values. Auth checks and config
resolution share that private context, so a server key hidden in a production
dotenv file is rejected. Environment values are never printed in the report.

### Sign-in and Android push

The selected EAS environment needs `EXPO_PUBLIC_SUPABASE_URL` and
`EXPO_PUBLIC_SUPABASE_ANON_KEY`. They are compiled into the app, so the URL and
public anon key must belong to the intended API's Supabase project. Never use a
Supabase service-role key in a mobile build. Supply values in the Expo project
settings rather than in chat or a tracked file.

After authentication and project linking, check the selected environment:

    npx eas-cli env:exec preview "npm run preflight:build preview"

`eas env:list` can print variable values, so do not paste its output into chat or
build evidence. Secret EAS variables cannot be downloaded by `env:exec`; use a
file-type EAS variable `GOOGLE_SERVICES_JSON` for the Firebase Android config.
It must describe the actual Android application `co.za.nowww.app`. An APK
without that file may install but does not prove Android push works. Push also
needs the project's FCM delivery credentials in Expo's credential settings.

The owner-provided local file was validated against Firebase project `no-c1a4a`
and this package. It stays Git ignored at `mobile/google-services.json`.
Preflight identifies a valid local file separately from unverified EAS file
delivery, FCM credentials and handset push. Supply the file to each selected
remote EAS environment; an ignored local file is not automatically uploaded.

### Observed cloud state on 12 October 2026

The existing cloud workspace has no Expo login and no local `EXPO_TOKEN`,
`EAS_PROJECT_ID`, mobile Supabase bindings or `GOOGLE_SERVICES_JSON` binding.
`eas-cli whoami` and `eas-cli project:info` both exited with status 1 because an
Expo account is required. The local preview preflight reported three blocking
checks: project placeholder and both missing mobile sign-in variables. The
canonical API answered with its database up. Remote EAS variables and signing
credentials remain **unverified**, rather than confirmed absent.

These observations do not authorize replacing an existing Expo project. Once
the real account/project bindings are available, inspect its existing internal
builds and credentials before queuing another build.

Independent checks in the same workspace passed Android Metro/Hermes export
(1,491 modules and 53 assets) and the root type check. Ten isolated preflight
regressions passed, covering invalid project identifiers, database failure,
profile selection, missing or mismatched Firebase files, rejecting public
service-role credentials and truthful readiness output. Five of the initial
six failed against the previous preflight before correction. The Android export
produces JavaScript bytecode; it is **not a signed APK** or hardware evidence.

Expo Doctor passed 19 of 21 checks; its schema and React Native Directory checks
could not reach their required APIs through the cloud network policy. The
offline SDK dependency check reported up-to-date packages with its explicit
offline reliability warning. Those network-dependent checks remain unverified.

## The build

An internal installable APK can also be built without an Expo account using the
[standalone pilot workflow](INTERNAL_ANDROID_PILOT.md). It uses a separate
`co.za.nowww.app.pilot` package, scheme and internal certificate. Expo/Firebase
access is still needed for the managed production build and native push setup;
the internal APK must not be represented as production/store signing.

From the repository root, `npm run mobile:build:preview` runs the Android-only
preview using the verified EAS CLI 24.12.1 from the mobile directory. The build
and submission scripts resolve that pinned CLI without requiring a global
installation; Expo authentication and project bindings are still required.

    cd mobile
    npx --yes --package=eas-cli@24.12.1 eas build --platform android --profile preview

Android returns an `.apk` you can install directly — sideload it, no store, no
review. Queue Android explicitly so a missing Apple account does not hold up
the device pass. Store submission is a separate action.

iOS returns an `.ipa` that needs a device UDID registered on an Apple Developer
account (paid, and enrolment can itself take a day or two). **If the Apple
account is not already in place, do the Android pass first and do not let iOS
hold up the pilot.**

## The development profile and localhost

The `development` profile points at `http://localhost:3000`, which on a phone
means *the phone itself*. It is correct for a simulator and useless on
hardware. For a real device against a local API, set your machine's LAN
address:

    EXPO_PUBLIC_API_URL=http://192.168.x.x:3000 npx expo start

Both devices must be on the same network, and the dev server must be bound to
that interface rather than to loopback.

For the pilot this mostly does not matter: `preview` points at the live
domain, which is what you want a real merchant or driver holding.

## What to check on the device, in this order

These are the things a browser could not tell us. Each one has bitten a real
app.

1. **Sign in.** The session goes to the platform keystore via
   `expo-secure-store`, which has no browser equivalent at all. If sign-in
   does not survive closing and reopening the app, nothing else matters.
2. **A document photograph.** Camera and library permission prompts, then the
   upload. The server verifies the object exists in storage before recording
   it, so a document that silently failed to upload will not appear on the
   checklist — if the checklist still says outstanding, it did not arrive.
3. **Location, with the screen off.** A General's position freezing the moment
   the app is backgrounded is the single most common way a delivery app
   betrays its drivers, and it is invisible in testing because a tester is
   looking at the screen.
4. **A notification arriving with the app closed.** Not backgrounded — closed.
5. **Checkout.** It opens the provider's page in the system browser
   deliberately: a card form inside an app's own web view is indistinguishable
   from a phishing screen. Check it returns to the app afterwards.
6. **Deep links.** `https://nowww.co.za/track/<id>` must open the app, not a
   browser. This is what the apex fix above was for, and Android verifies app
   links against the server, so it needs a real installed build to test.

## Still open, and honest about it

- **`assetlinks.json` for Android App Links.** `autoVerify: true` means
  Android checks `https://nowww.co.za/.well-known/assetlinks.json` for the
  app's production signing fingerprint. The route is now implemented and returns
  JSON/404 until `ANDROID_APP_LINKS_SHA256_FINGERPRINTS` is bound to complete,
  actual SHA256 certificate fingerprints (comma-separated for rotation).
  Retrieve the actual certificate from
  the existing approved signing project or production build; it is unavailable
  in this workspace. The internal pilot certificate is deliberately not used.
  Until the production association is verified,
  links open in a browser. Not a blocker for the pilot; a blocker for a
  polished demo.
- **iOS universal links** need the equivalent
  `apple-app-site-association`, and an Apple Developer team id.
- **`submit.production.ios`** still holds `REPLACE_` placeholders. They stop
  `eas submit`, never `eas build`, so they do not block a device pass.
