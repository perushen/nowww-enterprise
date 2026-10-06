import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authCallbackDestination, succeeded, wasEmailRoundTrip } from "@/lib/auth/callback";
import { recordEmailSignIn } from "@/lib/auth/sign-in-receipt";
import { safeNext } from "@/lib/auth/profile-validation";
import { authRequestOrigin } from "@/lib/auth/http";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = authRequestOrigin(request);
  // A human confirms email tokens with POST. Email scanners and prefetching
  // this GET must not consume a fresh token-hash link. With default templates,
  // the browser inherits the email session fragment through this redirect.
  if (!searchParams.has("code") && !searchParams.has("error")) {
    const confirm = new URL("/auth/confirm", origin);
    for (const key of ["token_hash", "type", "next"]) {
      const value = searchParams.get(key);
      if (value !== null) confirm.searchParams.set(key, key === "next" ? safeNext(value) : value);
    }
    const response = NextResponse.redirect(confirm);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  }
  let destination = "/auth/sign-in?error=auth&next=" + encodeURIComponent(safeNext(searchParams.get("next")));
  try {
    const supabase = await createClient();
    destination = await authCallbackDestination(searchParams, supabase.auth);
    /**
     * Recorded only on the way through, and only for an email round trip:
     * this is evidence that a message actually reached somebody's inbox, so a
     * failed attempt or an OAuth sign-in must not count. Awaited rather than
     * left floating, because a serverless instance can be frozen the moment
     * the response is returned and an unawaited write simply never happens.
     * It cannot throw -- see the module -- so it cannot cost a session.
     */
    if (succeeded(destination) && wasEmailRoundTrip(searchParams)) {
      await recordEmailSignIn();
    }
  } catch { /* No provider or personal data in public errors. */ }
  const response = NextResponse.redirect(new URL(destination, origin));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
