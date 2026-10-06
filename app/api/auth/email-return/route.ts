import { createClient } from "@/lib/supabase/server";
import { emailRequestClient } from "@/lib/auth/request";
import { authCallbackDestination, succeeded } from "@/lib/auth/callback";
import { callbackErrorMessage } from "@/lib/auth/messages";
import { authJson, sameOriginAuthRequest } from "@/lib/auth/http";
import { safeNext } from "@/lib/auth/profile-validation";
import { recordEmailSignIn } from "@/lib/auth/sign-in-receipt";
import { enforce } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOriginAuthRequest(request)) return authJson({ error: "Refresh this page before confirming sign-in." }, 403);
  const limited = enforce(request, "auth");
  if (limited) return limited;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return authJson({ error: "Send a valid sign-in request." }, 400);
    const destination = body.next === null || body.next === undefined ? "/auth/complete" : "/auth/complete?next=" + encodeURIComponent(safeNext(body.next));
    if (body.kind === "hash") {
      if (body.action !== "confirm" || typeof body.tokenHash !== "string" || !body.tokenHash || body.tokenHash.length > 512 || !["email", "magiclink", "signup"].includes(body.type)) return authJson({ error: "This sign-in link is invalid. Request a new one." }, 400);
      const params = new URLSearchParams({ token_hash: body.tokenHash, type: body.type });
      if (body.next !== null && body.next !== undefined) params.set("next", safeNext(body.next));
      const result = await authCallbackDestination(params, (await createClient()).auth);
      if (!succeeded(result)) return authJson({ error: callbackErrorMessage(new URL(result, request.url).searchParams.get("error")) }, 400);
      await recordEmailSignIn();
      return authJson({ destination: result });
    }
    if (body.kind !== "session" || !["inspect", "confirm"].includes(body.action) ||
      typeof body.accessToken !== "string" || !body.accessToken || body.accessToken.length > 16_384 ||
      typeof body.refreshToken !== "string" || !body.refreshToken || body.refreshToken.length > 4_096) {
      return authJson({ error: "This sign-in link is invalid. Request a new one." }, 400);
    }
    // Supabase verifies the token. Never trust decoded JWT claims or an email
    // supplied by the browser; inspection does not establish any session.
    const publicAuth = emailRequestClient().auth;
    const { data, error } = await publicAuth.getUser(body.accessToken);
    if (error || !data.user?.email || !data.user.email_confirmed_at) return authJson({ error: "This link has expired or could not be verified. Request a new one." }, 401);
    if (body.action === "inspect") return authJson({ email: data.user.email });
    // Validate the refresh token's owner before installing either token. A
    // browser must not be able to pair one user's access token with another's
    // refresh token and switch accounts on the next refresh.
    const refreshed = await publicAuth.refreshSession({ refresh_token: body.refreshToken });
    if (refreshed.error || !refreshed.data.session || refreshed.data.user?.id !== data.user.id) {
      return authJson({ error: "This sign-in link could not be verified. Request a new one." }, 401);
    }
    const auth = (await createClient()).auth;
    const installed = await auth.setSession(refreshed.data.session);
    if (installed.error || !installed.data.session || installed.data.user?.id !== data.user.id) return authJson({ error: "This sign-in link could not be verified. Request a new one." }, 401);
    await recordEmailSignIn();
    return authJson({ destination });
  } catch { return authJson({ error: "We could not confirm this sign-in. Please try again." }, 503); }
}
