import { NextResponse } from "next/server";

export function authJson(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: {
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}

/** Browser auth writes may only originate on this exact host. */
export function sameOriginAuthRequest(request: Request) {
  return request.headers.get("origin") === authRequestOrigin(request) &&
    request.headers.get("sec-fetch-site") !== "cross-site" &&
    request.headers.get("content-type")?.split(";")[0].trim() === "application/json";
}

/** Next's self-hosted URL can name its listening address rather than the host
 * the browser requested. Use the actual HTTP Host, never a forwarded host. */
export function authRequestOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (!host) return url.origin;
  const candidate = new URL(`${url.protocol}//${host}`);
  return candidate.host === host && !candidate.username && !candidate.password
    ? candidate.origin : url.origin;
}
