import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

/**
 * DO NOT RENAME THIS TO proxy.ts ON next 16.2.10. IT SILENTLY DOES NOTHING.
 *
 * The build prints a deprecation warning telling you to:
 *
 *   ⚠ The "middleware" file convention is deprecated. Please use "proxy" instead.
 *
 * and `PROXY_FILENAME = 'proxy'` really is in next/dist/lib/constants.js, so the
 * migration looks safe. It is not, on this version. Measured, with the file
 * renamed and the function renamed to `proxy` per the official codemod:
 *
 *   middleware.ts          .next/server/middleware-manifest.json → 1 entry
 *   proxy.ts (named)       → 0 entries
 *   proxy.ts (default)     → 0 entries
 *
 * With zero entries nothing in this file runs: no Supabase session refresh and
 * no CORS headers, so every native client loses the API and every browser
 * session stops being refreshed. The build still reports "Compiled
 * successfully" and even prints "ƒ Proxy (Middleware)" while emitting a
 * 221-byte stub, so nothing fails and nothing warns.
 *
 * Before trying again on a later version, verify the same way rather than
 * trusting the build output:
 *
 *   rm -rf .next && npm run build
 *   node -e "console.log(Object.keys(require('./.next/server/middleware-manifest.json').middleware).length)"
 *
 * One entry means it is wired. Zero means it is not, whatever the build said.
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
