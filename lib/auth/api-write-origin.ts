/** Browser/cookie CSRF boundary, not authentication or provider verification. */
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const SIGNED_WEBHOOK_PATHS = new Set([
  "/api/webhooks/paystack", "/api/webhooks/stripe", "/api/webhooks/whatsapp",
]);

/**
 * Originless native/service callers still need the route's verified bearer or
 * provider credentials. An arbitrary Authorization header cannot exempt an
 * ambient cookie: identity resolution deliberately prefers the cookie actor.
 * Do not require JSON here; authenticated multipart uploads need the same origin
 * protection and their route-specific content validation.
 */
export function apiWriteOriginAllowed(request: Request): boolean {
  let url: URL;
  try { url = new URL(request.url); } catch { return false; }
  const path = url.pathname;
  if (!path.startsWith("/api/")) return true;
  // Recovery also changes orders/money through GET and has an admin-cookie
  // fallback. A cross-site top-level GET would carry SameSite=Lax cookies.
  if (!WRITE_METHODS.has(request.method.toUpperCase()) &&
      !(["GET", "HEAD"].includes(request.method.toUpperCase()) && path === "/api/cron/recovery")) return true;
  // Only these exact routes validate a signed provider body before any effect.
  // An unknown webhook-like prefix must never grant an exemption.
  if (SIGNED_WEBHOOK_PATHS.has(path)) return true;

  const origin = request.headers.get("origin");
  const cookie = request.headers.get("cookie")?.trim();
  const site = request.headers.get("sec-fetch-site");
  const mode = request.headers.get("sec-fetch-mode");
  if (origin === null && !cookie && site === null && mode === null) return true;

  if (!origin || origin === "null" || site === "cross-site" || site === "same-site") return false;
  // The actual Host handles a self-hosted listening URL. Never accept a
  // forwarded host/protocol as a browser-origin bypass.
  try {
    const host = request.headers.get("host");
    const expected = host ? new URL(`${url.protocol}//${host}`) : url;
    if (host && (expected.host !== host || expected.username || expected.password)) return false;
    return origin === expected.origin;
  } catch { return false; }
}
