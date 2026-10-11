import { PILOT_STAGING_PROJECT_REF, previewAuthIsolationHazards } from "../staging-isolation";

/** Public project credentials only. Never use a service-role key for sign-in. */
export function publicSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const target = process.env.VERCEL_ENV || process.env.NEXT_PUBLIC_NOWWW_DEPLOYMENT_ENV;
  const authHazards = previewAuthIsolationHazards({
    VERCEL_ENV: target,
    NOWWW_STAGING_SUPABASE_PROJECT_REF: typeof window === "undefined"
      ? process.env.NOWWW_STAGING_SUPABASE_PROJECT_REF : PILOT_STAGING_PROJECT_REF,
    NEXT_PUBLIC_SUPABASE_URL: url,
  });
  return url && key && authHazards.length === 0
    ? { url: url.replace(/\/$/, ""), key } : null;
}

/** Bound auth network calls; public pages must survive a provider outage. */
export const authFetch: typeof fetch = (input, init) => fetch(input, {
  ...init,
  signal: init?.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(8_000)])
    : AbortSignal.timeout(8_000),
});
