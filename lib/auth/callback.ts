import type { SupabaseClient } from "@supabase/supabase-js";
import { safeNext } from "@/lib/auth/profile-validation";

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
    if (!result.data.session || !result.data.user?.email_confirmed_at) return failed("auth");
    // Profile creation is retriable on /auth/complete, after session cookies have
    // been saved. A transient database failure must not consume another link.
    return `/auth/complete?next=${next}`;
  } catch { return failed("auth"); }
}
