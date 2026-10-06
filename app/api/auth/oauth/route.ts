import { createClient } from "@/lib/supabase/server";
import { authAvailability } from "@/lib/auth/settings";
import { OAUTH_PROVIDERS, oauthErrorMessage } from "@/lib/auth/oauth";
import { authJson, authRequestOrigin, sameOriginAuthRequest } from "@/lib/auth/http";
import { safeNext } from "@/lib/auth/profile-validation";
import { enforce } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOriginAuthRequest(request)) return authJson({ error: "Refresh this page before signing in." }, 403);
  const limited = enforce(request, "auth");
  if (limited) return limited;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return authJson({ error: "Send a valid sign-in request." }, 400);
    const provider = OAUTH_PROVIDERS.find(p => p.id === body.provider);
    if (!provider) return authJson({ error: "Choose an available sign-in method." }, 400);
    const config = await authAvailability();
    if (!config.providers.includes(provider.id)) return authJson({ error: oauthErrorMessage(provider.id, { message: "provider is not enabled" }) }, 503);
    const redirectTo = new URL("/api/auth/callback", authRequestOrigin(request));
    if (body.next !== null && body.next !== undefined) redirectTo.searchParams.set("next", safeNext(body.next));
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithOAuth({ provider: provider.id, options: {
      redirectTo: redirectTo.href, skipBrowserRedirect: true,
    } });
    if (error || !data.url) return authJson({ error: oauthErrorMessage(provider.id, error) }, 400);
    return authJson({ url: data.url });
  } catch { return authJson({ error: "Sign-in could not be opened. Try email instead." }, 503); }
}
