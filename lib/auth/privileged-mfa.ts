import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { createClient } from "@/lib/supabase/server";
import { subjectFromToken, looksLikeAccessToken } from "@/lib/supabase/verify";
import type { Identity } from "@/lib/auth/identity";

/** Decode assurance only after the auth service has verified this exact token and subject. */
export async function privilegedMfa(req: Request, identity: Identity) {
  if (identity.mode === "demo") return isLocalDemoAllowed();
  if (identity.mode !== "supabase" || !identity.supabaseId) return false;
  try {
    let token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) {
      const client = await createClient();
      const { data } = await client.auth.getSession();
      token = data.session?.access_token;
    }
    if (!token || !looksLikeAccessToken(token)) return false;
    const subject = await subjectFromToken(token);
    if (!subject?.emailConfirmed || subject.id !== identity.supabaseId) return false;
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return claims.aal === "aal2" && claims.sub === subject.id && typeof claims.exp === "number" && claims.exp * 1000 > Date.now();
  } catch { return false; }
}
