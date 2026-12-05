import type { SupabaseClient } from "@supabase/supabase-js";
import { safeNext } from "@/lib/auth/profile-validation";

/**
 * Was this callback the end of an email round trip?
 *
 * Two shapes reach here and only one of them proves an email arrived:
 *
 *   - `token_hash` with an email-ish type, which is what Supabase sends when
 *     its templates use the token_hash flow. Unambiguous.
 *   - `code`, which is ambiguous on its own: OAuth returns one, and so does a
 *     magic link under PKCE. So the sign-in page marks the links it asks for
 *     with `via=email` in its redirect URL, and that marker is what tells the
 *     two apart.
 *
 * Reading `code` alone as email would count every Google sign-in as proof
 * that email works, which is precisely the false green this is meant to
 * prevent.
 */
export function wasEmailRoundTrip(params: URLSearchParams): boolean {
  if (params.get("via") === "email") return true;
  const type = params.get("type");
  return Boolean(params.get("token_hash")) && (type === "email" || type === "signup" || type === "magiclink");
}

/** A destination that means the session exists and the person is through. */
export function succeeded(destination: string): boolean {
  return destination.startsWith("/auth/complete");
}

type CallbackAuth = Pick<SupabaseClient["auth"], "exchangeCodeForSession" | "verifyOtp">;

/** Both OAuth PKCE codes and Supabase email-template token hashes are verified. */
export async function authCallbackDestination(params: URLSearchParams, auth: CallbackAuth) {
  const next = encodeURIComponent(safeNext(params.get("next")));
  const failed = (reason: string) => `/auth/sign-in?error=${reason}&next=${next}`;
  if (params.has("error")) return failed(params.get("error_code") === "otp_expired" ? "expired" : "auth");
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if ((!code && !tokenHash) || (code && tokenHash)) return failed("auth");
  try {
    const result = code
      ? await auth.exchangeCodeForSession(code)
      : type === "email" || type === "signup" || type === "magiclink"
        ? await auth.verifyOtp({ token_hash: tokenHash!, type })
        : null;
    if (!result) return failed("auth");
    if (result.error) {
      if (result.error.code === "otp_expired") return failed("expired");
      if (["flow_state_not_found", "bad_code_verifier", "flow_state_expired"].includes(result.error.code || "")) return failed("browser");
      return failed("auth");
    }
    if (!result.data.session) return failed("auth");
    /**
     * A verified email is required, and that is not negotiable: it is what
     * stops an unverified address being used to land on somebody else's
     * account. But it fails for a reason worth telling apart.
     *
     * X in particular often returns no email -- it is not part of the default
     * scope and many accounts have none verified. Reported as a generic `auth`
     * failure, that sends an operator to check client secrets that were correct
     * all along. Google and Apple both supply a verified address, so this
     * almost always means X, or a provider scope that was never granted.
     */
    if (!result.data.user?.email_confirmed_at) return failed("email");
    // Profile creation is retriable on /auth/complete, after session cookies have
    // been saved. A transient database failure must not consume another link.
    // No next when none was asked for, so /auth/complete can send a merchant
    // or a General to their own console instead of the customer home.
    return params.get("next") ? `/auth/complete?next=${next}` : "/auth/complete";
  } catch { return failed("auth"); }
}
