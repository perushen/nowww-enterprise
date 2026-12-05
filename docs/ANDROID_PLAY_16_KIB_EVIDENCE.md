# Android 16 KiB release evidence

This adds a static APK check, not a second AAB/signature gate. First verify the
signed exact-source AAB with [the Android Play gate](ANDROID_PLAY_RELEASE_VERIFICATION.md).
Then use official bundletool and Android SDK build tools 35.0.0 or later:

```sh
java -jar /tools/bundletool.jar dump config --bundle=/private/exact-candidate.aab
python3 mobile/scripts/verify-android-page-size.py /private/universal.apk /tools/android-sdk/build-tools/36.0.0
```

The bundle config should report `PAGE_ALIGNMENT_16K`. Produce the universal APK
from that same AAB with `bundletool build-apks --mode=universal` in a private
test context; a universally built or locally signed diagnostic artifact is not
equivalent to the split APKs Google Play actually delivers. Also inspect the
delivered splits, and do a supported OS cold launch and journey smoke test with
`adb shell getconf PAGE_SIZE` returning `16384`. Record exact AAB/APK hashes,
test infrastructure, app version and observed results. Use the Android
[16 KB compatibility guide](https://developer.android.com/guide/practices/page-sizes)
for the delivered-APK and runtime checks.

The checker needs Python 3.11+ and a trusted Android SDK directory with `aapt` and `zipalign`.
It validates page-aligned ZIP contents using official `zipalign -P 16` and checks
every arm64-v8a and x86_64 library's ELF load segments. It defaults to
`co.za.nowww.app`; add `--pilot` only for diagnostic `.pilot` APKs. A pass is
static evidence only, not a device or Play Console pass.

## Background location scope

Current native config declares background location for optional General
tracking, both explicitly and through Expo Location. Hiding a driver button or
removing the explicit permission alone does not govern generated manifests.
Use `--customer-only` to reject release APKs containing
`ACCESS_BACKGROUND_LOCATION`. Before using that mode for a store release,
disable background tracking in the Android variant and test that General flows
cannot be entered; confirm foreground/manual customer pickup still works.
If shipping General background tracking instead, verify approved collection
and the live declaration, prominent disclosure, review instructions, and
privacy classification via
[Play Console guidance](https://support.google.com/googleplay/android-developer/answer/9799150).
