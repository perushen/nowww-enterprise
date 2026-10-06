import { createClient } from "@/lib/supabase/server";
import { emailRequestClient } from "@/lib/auth/request";
import { authAvailability } from "@/lib/auth/settings";
import { authMessage } from "@/lib/auth/messages";
import { authJson, authRequestOrigin, sameOriginAuthRequest } from "@/lib/auth/http";
import { emailRedirectTo } from "@/lib/auth/return";
import { safeNext } from "@/lib/auth/profile-validation";
import { recordEmailSignIn } from "@/lib/auth/sign-in-receipt";
import { enforce } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOriginAuthRequest(request)) return authJson({ error: "This sign-in request could not be verified. Refresh and try again." }, 403);
  const limited = enforce(request, "auth");
  if (limited) return limited;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return authJson({ error: "Send a valid sign-in request." }, 400);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return authJson({ error: "Enter a valid email address." }, 400);
    if (!["magic", "password", "signup", "verify"].includes(body.action)) return authJson({ error: "Choose a sign-in method." }, 400);
    const config = await authAvailability();
    if (!config.configured || config.emailEnabled === false) return authJson({ error: "Email sign-in is temporarily unavailable. Please try again later." }, 503);
    const destination = body.next === null || body.next === undefined ? "/auth/complete" : "/auth/complete?next=" + encodeURIComponent(safeNext(body.next));
    if (body.action === "magic") {
      const { error } = await emailRequestClient().auth.signInWithOtp({ email, options: {
        emailRedirectTo: emailRedirectTo(authRequestOrigin(request), body.next),
        shouldCreateUser: config.signUpEnabled !== false,
      } });
      if (error) return authJson({ error: authMessage(error), retryAfterSeconds: error.status === 429 ? 60 : undefined }, error.status === 429 ? 429 : 400);
      return authJson({ sent: true, retryAfterSeconds: 60 });
    }
    if (body.action === "signup") {
      if (config.signUpEnabled === false) return authJson({ error: "New accounts are not available at the moment. Sign in to an existing account." }, 403);
      if (typeof body.password !== "string" || body.password.length < 8 || body.password.length > 128) return authJson({ error: "Use a password between 8 and 128 characters." }, 400);
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
      if (!name) return authJson({ error: "Enter your name." }, 400);
      const { data, error } = await emailRequestClient().auth.signUp({ email, password: body.password, options: {
        data: { full_name: name }, emailRedirectTo: emailRedirectTo(authRequestOrigin(request), body.next),
      } });
      if (error) return authJson({ error: authMessage(error) }, error.status === 429 ? 429 : 400);
      if (data.session && data.user?.email_confirmed_at) {
        const auth = (await createClient()).auth;
        const installed = await auth.setSession(data.session);
        if (installed.error) return authJson({ error: authMessage(installed.error) }, 400);
        return authJson({ destination });
      }
      return authJson({ sent: true, retryAfterSeconds: 60 });
    }
    const auth = (await createClient()).auth;
    if (body.action === "password" && (typeof body.password !== "string" || !body.password || body.password.length > 128)) return authJson({ error: "Enter your password." }, 400);
    if (body.action === "verify" && (typeof body.token !== "string" || !/^\d{6,10}$/.test(body.token))) return authJson({ error: "Enter the code from your newest email." }, 400);
    const { data, error } = body.action === "verify"
      ? await auth.verifyOtp({ email, token: body.token, type: "email" })
      : await auth.signInWithPassword({ email, password: body.password });
    if (error) return authJson({ error: authMessage(error) }, error.status === 429 ? 429 : 400);
    if (!data.session || !data.user?.email_confirmed_at) return authJson({ error: "Confirm your email before signing in." }, 401);
    if (body.action === "verify") await recordEmailSignIn();
    return authJson({ destination });
  } catch { return authJson({ error: "Sign-in could not be completed. Please try again." }, 503); }
}
