# Getting the app onto a real phone

The app renders — `npm run smoke:screens` opens all sixteen screens in a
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

It exits non-zero on anything that would fail the build, and prints warnings
for things that are fine internally but not for a store submission.

The one blocking item today:

### EAS project id

    npx eas login
    npx eas init

This writes a real project id in place of `replace-with-eas-project-id`.
Without it a build is rejected *after* queueing, which costs a slot and ten
minutes every time. An Expo account is free; this is the only thing in the
mobile path that needs one.

## The build

    npm run build:preview            # internal, both platforms

Android returns an `.apk` you can install directly — sideload it, no store, no
review. That is the fast path and it is how the first device pass should
happen.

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
  app's signing fingerprint. That fingerprint does not exist until the first
  EAS build has been signed, so the file cannot be written yet. Until it is,
  links open in a browser. Not a blocker for the pilot; a blocker for a
  polished demo.
- **iOS universal links** need the equivalent
  `apple-app-site-association`, and an Apple Developer team id.
- **`submit.production.ios`** still holds `REPLACE_` placeholders. They stop
  `eas submit`, never `eas build`, so they do not block a device pass.
