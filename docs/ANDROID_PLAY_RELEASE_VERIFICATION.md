# Verify a NOWWW Google Play Android App Bundle

This is an offline artifact gate. It does not build, upload, register, submit,
or release anything. Use the signed AAB from the **reviewed production EAS
profile** of the exact candidate SHA. The signed internal pilot APK
(`co.za.nowww.app.pilot`) is not a Play artifact.

From the repo root, with Node 22+, JDK 21+, an official
[bundletool JAR](https://github.com/google/bundletool/releases), and the
owner-verified **upload certificate** SHA-256 from Play Console (not the
Play-managed app signing certificate) in `NOWWW_PLAY_UPLOAD_CERT_SHA256`:

```sh
node mobile/scripts/verify-play-bundle.mjs /private/exact-candidate.aab /tools/bundletool.jar
```

Record the JSON alongside the EAS build URL and source SHA. A pass confirms
bundletool validation, manifest package `co.za.nowww.app`, target API 36+,
a positive Play-range version code, and valid pinned upload signing for all
payload entries, including the embedded JS. The checksum identifies the exact
AAB. It does not assert the version code is unused in Play, **16 KB page size**
compatibility of all delivered native libraries, physical handset behavior,
account verification, reviewer approval, or Play acceptance.

Before release, confirm the target rule remains current, run the official
16 KB alignment checks on Play-delivered APKs, and verify the owner-controlled
Play record, user access/deletion flows, updated privacy and Data safety
declarations, and the background-location declaration and disclosure against
the actual artifact. For affected new personal accounts, Google also requires
a closed test with at least 12 testers opted in for 14 continuous days before
applying for production access. Do not claim ride availability not authorized
for the pilot.

- [Google Play target API levels](https://support.google.com/googleplay/android-developer/answer/11926878)
- [Google Play App Signing](https://developer.android.com/studio/publish/app-signing)
- [16 KB Android compatibility](https://developer.android.com/guide/practices/page-sizes)
- [Play background location](https://support.google.com/googleplay/android-developer/answer/9799150)
- [Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Play personal account testing](https://support.google.com/googleplay/android-developer/answer/14151465)

Run fixture checks without a network or a release artifact:

```sh
node --test mobile/scripts/verify-play-bundle.test.mjs
```
