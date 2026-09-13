import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authCallbackDestination } from "@/lib/auth/callback";
import { safeNext } from "@/lib/auth/profile-validation";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  let destination = "/auth/sign-in?error=auth&next=" + encodeURIComponent(safeNext(searchParams.get("next")));
  try {
    const supabase = await createClient();
    destination = await authCallbackDestination(searchParams, supabase.auth);
  } catch { /* No provider or personal data in public errors. */ }
  const response = NextResponse.redirect(new URL(destination, origin));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
