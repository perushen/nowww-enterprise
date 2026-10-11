import { createClient as createBrowserSessionClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicSupabaseConfig, authFetch } from "./config";

/**
 * Verifying who is calling, in one place.
 *
 * Identity resolution should not need to know the shape of the auth provider's
 * user object, and isolated tests should not need a live auth service. Both
 * needs are met by narrowing the provider down to this one small answer.
 */

 type VerifiedSubject = {
  /** The auth service's own identifier. The only thing an account is matched on. */
  id: string;
  email: string | null;
  emailConfirmed: boolean;
} | null;

/**
 * Test seam, mirroring lib/prisma.ts and lib/stripe.ts. Nothing in the
 * application sets this.
 */
const globalForAuth = globalThis as unknown as {
  supabaseAuth?: {
    fromCookies?: () => Promise<VerifiedSubject>;
    fromToken?: (token: string) => Promise<VerifiedSubject>;
  };
};

function toSubject(user: { id: string; email?: string | null; email_confirmed_at?: string | null } | null): VerifiedSubject {
  if (!user?.id) return null;
  return {
    id: user.id,
    email: user.email ?? null,
    emailConfirmed: Boolean(user.email_confirmed_at),
  };
}

/** The browser session. Throws if the auth service cannot be reached. */
export async function subjectFromCookies(): Promise<VerifiedSubject> {
  if (globalForAuth.supabaseAuth?.fromCookies) return globalForAuth.supabaseAuth.fromCookies();
  const supabase = await createBrowserSessionClient();
  const { data } = await supabase.auth.getUser();
  return toSubject(data.user);
}

/**
 * A native client's access token.
 *
 * Verified with the auth service on every request rather than decoded locally:
 * an expired or revoked session has to stop working immediately, and a
 * self-signed token must never be believed.
 */
export async function subjectFromToken(token: string): Promise<VerifiedSubject> {
  if (globalForAuth.supabaseAuth?.fromToken) return globalForAuth.supabaseAuth.fromToken(token);

  const config = publicSupabaseConfig();
  if (!config) return null;

  const client = createSupabaseClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: authFetch },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error) return null;
  return toSubject(data.user);
}

/** Structurally a JWT. Cheap rejection before spending a round trip. */
export function looksLikeAccessToken(token: string) {
  return Boolean(token) && token.length <= 4000 && token.split(".").length === 3;
}
