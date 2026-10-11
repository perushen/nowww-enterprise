import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { apiWriteOriginAllowed } from "@/lib/auth/api-write-origin";

/**
 * Not yet renamed to proxy.ts, deliberately -- read this before you do it.
 *
 * Next 16 deprecates this file name in favour of proxy.ts, with the function
 * renamed to `proxy`, and the build prints a warning saying so. An earlier
 * attempt concluded the renamed file "silently does nothing" because
 * .next/server/middleware-manifest.json then has 0 entries. That was the
 * wrong measure: the proxy runs on Node.js, not the edge runtime, so it is
 * not listed in that manifest.
 *
 * Measured on 3 October 2026, next 16.2.10, `next build && next start`,
 * by behaviour rather than manifests:
 *
 *   middleware.ts  OPTIONS /api/health -> 204 with CORS; GET has CORS
 *   proxy.ts       the same, and a temporary `x-proxy-probe` header set
 *                  after updateSession came back on /api/health and /explore
 *
 * So the rename works locally. It has not been proven on Vercel, and if it
 * silently stopped running there, every native client would lose CORS and
 * browser sessions would stop refreshing, with nothing failing loudly. Do it
 * on a preview deployment first and check there, with curl, not the build log:
 *
 *   curl -s -D - -o /dev/null -X OPTIONS https://<preview>/api/health   # 204, access-control-allow-origin
 *   curl -s -D - -o /dev/null https://<preview>/api/health              # access-control-allow-origin
 *
 * and sign in, wait out the access token, and confirm the session refreshes.
 */

export async function middleware(request: NextRequest) {
  // CORS preflight for mobile clients
  if (
    request.method === "OPTIONS" &&
    request.nextUrl.pathname.startsWith("/api/")
  ) {
    return new NextResponse(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  if (!apiWriteOriginAllowed(request)) {
    return NextResponse.json({ error: "This request could not be verified. Refresh and try again." }, {
      status: 403,
      headers: {
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    });
  }

  const response = await updateSession(request);

  if (request.nextUrl.pathname.startsWith("/api/")) {
    response.headers.set("Access-Control-Allow-Origin", "*");
    response.headers.set(
      "Access-Control-Allow-Methods",
      "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    );
    response.headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization",
    );
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
