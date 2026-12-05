# NOWWW iOS: TestFlight and App Store preparation

## Current evidence

The signed-device pipeline is **not verified**. GitHub run [47188830062](https://github.com/perushen/nowww-enterprise/actions/runs/47188830062) launched a Release **simulator** build at `9293da0`. Artifact `15769411884` was a simulator archive, not a signed iPhone IPA. The existing production EAS submit profile still contains Apple placeholders. Existing internal/ad-hoc profiles point at production and are not approved for authenticated QA.

## Fail-closed QA identity

Use an owner-approved separate Apple App ID/App Store Connect record, separate Expo project, and handset-accessible isolated API/Auth project. Do not put account credentials, TestFlight tokens, a Vercel bypass secret, or Supabase server keys in a mobile build. No account or provider changes are performed by this code.

Create an `ios-testflight-qa` build/submit profile only after those resources exist. It needs store distribution, EAS `preview` environment, `autoIncrement: true` (or `"buildNumber"`), `ios.simulator: false`, and `ios.image: "macos-tahoe-26.5-xcode-26.6"` (Expo SDK 57). Bind the QA submit profile to the verified Apple team/App Store Connect app; do not reuse production placeholders.

Use the following named variables in the approved QA context; no real values belong in Git:

- `NOWWW_IOS_QA_BUILD=true` and `NOWWW_IOS_QA_BUNDLE_ID` under `co.za.nowww.app.qa`.
- `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY` for isolated QA. Bind the expected origins via `NOWWW_IOS_QA_API_ORIGIN` and `NOWWW_IOS_QA_AUTH_ORIGIN`; record the actual production Auth origin separately as `NOWWW_IOS_PRODUCTION_AUTH_ORIGIN` so the build can reject it.
- Bind approved `EAS_PROJECT_ID` and `NOWWW_IOS_QA_EAS_PROJECT_ID` to the separate QA project, and `NOWWW_IOS_PRODUCTION_EAS_PROJECT_ID` to production for isolation verification.
- Resolve Expo config in that exact QA context. Set `NOWWW_IOS_QA_RESOLVED_BUNDLE_ID`, `NOWWW_IOS_QA_RESOLVED_EAS_PROJECT_ID`, and `NOWWW_IOS_QA_RESOLVED_SCHEME` from the resolved output, not guessed values. The QA scheme is `nowww-qa`, not the production `nowww`. Do not claim QA deep-link/push compatibility until separately exercised.

Run `node --test mobile/scripts/ios-testflight-precheck.test.mjs` with Node 24. Then run `node mobile/scripts/ios-testflight-precheck.mjs mobile/eas.json ios-testflight-qa`. A configuration pass does not prove ownership, signing, deployment security, install, notifications or review. Verify the staging API itself cannot place real orders, invoke live providers, or expose production data. Record exact source, Xcode/SDK, version/build number, signing team, IPA checksum, approved TestFlight group and device results.

## Store listing and submission gates

- App Store Connect uploads require [Xcode 26+ and the iOS/iPadOS 26 SDK or later](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a/). The Expo [build infrastructure reference](https://docs.expo.dev/build-reference/infrastructure/) lists the pinned SDK 57 image. Verify final SDK in the archive; do not assume a passing simulator proves compliance.
- The listing should describe only enabled, verified services. Capture an actual iPhone screenshot and an iPad screenshot because this app declares tablet support; follow [Apple’s current screenshot specs](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/). Prepare support and privacy URLs, an age rating, description, subtitle and keywords.
- Audit native/SDK data collection and required-reason manifests; reconcile with [App Privacy details](https://developer.apple.com/app-store/app-privacy-details/) and [privacy manifest requirements](https://developer.apple.com/documentation/bundleresources/adding-a-privacy-manifest-to-your-app-or-third-party-sdk). Verify the in-app privacy route matches actual location/push/SDK behaviour.
- Provide a dedicated synthetic reviewer login or a fully featured non-live demo mode with review notes; test without OTPs tied to an owner’s device. [Review guidelines](https://developer.apple.com/app-store/review/guidelines/) also require [in-app account deletion initiation](https://developer.apple.com/go/?id=ar-ad-support) if users can create accounts. A website-specific privacy email link is not evidence that the native flow is implemented.
- [TestFlight](https://developer.apple.com/testflight/) internal testing, external beta review and public App Review are separate gates. A QA bundle does not create or upload the real listing bundle. Keep production upload, release and live work disabled until owner approval and prerequisite evidence.
