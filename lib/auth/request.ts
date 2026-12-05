import { createClient } from "@supabase/supabase-js";
import { publicSupabaseConfig, authFetch } from "@/lib/supabase/config";

/**
 * Email requests carry no PKCE challenge. A token-hash template is preferred;
 * default Supabase templates can also return an email session to our explicit
 * confirmation screen. Neither depends on the requesting browser's storage.
 * This client never persists a session. OAuth uses the separate SSR PKCE client.
 */
export function emailRequestClient() {
  const config = publicSupabaseConfig();
  if (!config) throw new Error("Authentication unavailable");
  return createClient(config.url, config.key, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: authFetch },
  });
}
