# Web completion: mobile handoff

Updated 18 October 2026. This increment targets the web application on `codex/web-operations-completion`; it does not claim an Android/iOS release or handset acceptance.

Shared customer/merchant status contracts and compatibility fixtures were updated. Mobile TypeScript passes. The native ride browser harness exercises the actual React Native ride component through react-native-web with controlled session, routing, geocoding and HTTP adapters. Its results test component behaviour; they do not prove native location permissions, SecureStore, background delivery or real navigation. Remote CI retains Metro/export and screen compatibility checks.

The founder can review source/CI/preview through the linked GitHub PR and browser images from a phone. All development and local verification ran in the cloud; no laptop commands are required. Use [PILOT_OPERATIONS_RUNBOOK.md](PILOT_OPERATIONS_RUNBOOK.md) for the role rehearsal and protected settings paths.

Before any native publication, follow the existing [mobile build guide](MOBILE_BUILD.md), verify the actual EAS owner/project and current secure bindings, build the approved candidate, and record representative Android foreground/background push, account switching, denied/weak GPS, intermittent data, tracking freshness and navigation handoff. Keep Paystack/provider modes and publication controls unchanged until separately authorized. Do not equate a web screenshot or native typecheck with a working installed release.
