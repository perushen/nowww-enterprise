import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authCallbackDestination, succeeded, wasEmailRoundTrip } from "@/lib/auth/callback";
import { recordEmailSignIn } from "@/lib/auth/sign-in-receipt";
import { safeNext } from "@/lib/auth/profile-validation";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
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
