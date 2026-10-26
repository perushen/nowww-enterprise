/**
 * HTTPS App Links intentionally claim only actual top-level Expo Router pages.
 * All checkout, browser sign-in, provider callback, WhatsApp payment review,
 * API and merchant URLs MUST remain in the browser.
 *
 * Changing this table requires signed Android builds and a handset App Links
 * verification: an OTA JavaScript update cannot change AndroidManifest.xml.
 */
export const NOWWW_NATIVE_APP_LINK_PATHS = [
  "/",
  "/orders",
  "/ride",
  "/noah",
  "/chat",
  "/support",
] as const;

export function isNowwwNativeAppLink(url: string): boolean {
  let target: URL;
  try { target = new URL(url); } catch { return false; }
  return target.protocol === "https:" &&
    (target.hostname === "nowww.co.za" || target.hostname === "www.nowww.co.za") &&
    NOWWW_NATIVE_APP_LINK_PATHS.some(path => target.pathname === path) &&
    !target.username && !target.password;
}
