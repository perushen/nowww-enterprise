# Native ride recovery preview

25 October 2026. These are local, controlled RN-web renders of the changed native ride component at a 390 CSS-pixel viewport. They are functional error/recovery previews, not hosted or handset screenshots. Session, route pricing, geocoding, HTTP and navigation are fixtures. Font assets/app chrome are not loaded by this isolated component harness; the production app's existing Outfit configuration is unchanged.

- [Light recovery](light-recovery.png)
- [Dark recovery](dark-recovery.png)

Both show a deliberately failed original-booking check. No new request is submitted; the form remains blocked and the customer can check the original ride or open orders. The displayed route is synthetic. No real payment, driver or trip is represented.

Source hashes and the final 40-group report: [native evidence](../../../evidence/continuation-2026-10-25/native-ride/README.md).

This adds recovery behaviour within the existing theme. It is not a substantial visual redesign. No current before-screen was captured, so no before/after comparison or measured visual improvement is claimed.
