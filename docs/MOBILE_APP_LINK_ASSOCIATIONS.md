# App Link and Universal Link release gates

The association endpoints intentionally return a non-cacheable JSON 404 until approved release metadata, a narrow route selection and final native-package verification are all configured. A 200 only proves web association metadata is served, not store distribution or handset behaviour.

## Android from Google Play

- Set `ANDROID_APP_LINKS_SHA256_FINGERPRINTS` to the SHA-256 fingerprint(s) from **Play app signing**, not the upload key, emulator, development or pilot certificate (up to four comma-separated fingerprints for rotation).
- Choose `ANDROID_APP_LINKS_ALLOWED_PATHS` from the reviewed public customer routes: `/agent`, `/feed`, `/offers`, `/ride`, and `/track/*`. Tracking is still owner-gated; a link grants no access.
- **Do not turn on `ANDROID_APP_LINKS_NATIVE_FILTERS_VERIFIED` for the current broad manifest.** Android 14 and earlier ignore server dynamic rules. Scope the final signed manifest for both hosts to the same selected exact paths, using a /track/ prefix only if tracking is selected. Remove any '/' catch-all. Verify release-package resolution on Android ≤14 as well as Android 15+; only then is `true` appropriate. Android 15+ additionally receives the explicit ordered path rules followed by a deny-all rule. [Android platform reference](https://developer.android.com/training/app-links/configure-assetlinks).

## Apple

- Obtain the verified signed build's Application Identifier Prefix/Team ID and production bundle ID. Bind `IOS_APP_LINKS_TEAM_ID` and `IOS_APP_LINKS_BUNDLE_ID`; this code accepts the release bundle only, not a QA bundle. A legacy non-Team ID prefix requires separate review.
- Set `IOS_APP_LINKS_ALLOWED_PATHS` to the same type of narrow route list. Verify the final signed builds have `applinks:nowww.co.za` and `applinks:www.nowww.co.za` entitlements, and only then set `IOS_APP_LINKS_NATIVE_ENTITLEMENT_VERIFIED=true`. There are no wildcard hosts, auth, account, API, checkout or staff paths. [Apple platform reference](https://developer.apple.com/documentation/Xcode/supporting-associated-domains).
- This change serves the web association file only. It does not add the Apple entitlement to a device build.

## Verify a configured release

Check both HTTPS hostnames return 200 JSON without redirects or sign-in for the exact well-known URLs. Exercise allowed and disallowed paths on actual signed devices so the browser remains the handler for auth, payment, privacy/account changes, and staff/admin pages. Check revocation/fallback behaviour before launch. Retain only redacted device evidence. If bindings are missing or explicitly removed, keep browser links as the fallback; OS/Apple CDN caches may take time to refresh. Do not apply any of these settings to production before approval.
