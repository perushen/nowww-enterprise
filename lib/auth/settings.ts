import { OAUTH_PROVIDERS, type OAuthProviderId } from "./oauth";
import { publicSupabaseConfig, authFetch } from "@/lib/supabase/config";

export type AuthAvailability = {
  configured: boolean;
  status: "ready" | "unavailable" | "unconfigured";
  emailEnabled: boolean | null;
  signUpEnabled: boolean | null;
  providers: OAuthProviderId[];
};

export function readAuthAvailability(value: unknown): AuthAvailability {
  const settings = value as { external?: Record<string, unknown>; disable_signup?: unknown } | null;
  if (!settings?.external || typeof settings.external !== "object" || Array.isArray(settings.external)) {
    return { configured: true, status: "unavailable", emailEnabled: null, signUpEnabled: null, providers: [] };
  }
  return {
    configured: true,
    status: "ready",
    emailEnabled: typeof settings.external.email === "boolean" ? settings.external.email : null,
    signUpEnabled: typeof settings.disable_signup === "boolean" ? !settings.disable_signup : null,
    providers: OAUTH_PROVIDERS.filter(p => settings.external?.[p.id] === true).map(p => p.id),
  };
}

let cached: { project: string; until: number; value: AuthAvailability } | undefined;
export async function authAvailability(): Promise<AuthAvailability> {
  const config = publicSupabaseConfig();
  if (!config) return { configured: false, status: "unconfigured", emailEnabled: false, signUpEnabled: false, providers: [] };
  if (cached?.project === config.url && cached.until > Date.now()) return cached.value;
  let value: AuthAvailability = { configured: true, status: "unavailable", emailEnabled: null, signUpEnabled: null, providers: [] };
  try {
    const response = await authFetch(`${config.url}/auth/v1/settings`, {
      headers: { apikey: config.key }, cache: "no-store",
    });
    if (response.ok) value = readAuthAvailability(await response.json());
  } catch { /* Report unknown availability, never manufacture working SSO buttons. */ }
  cached = { project: config.url, until: Date.now() + (value.status === "ready" ? 60_000 : 5_000), value };
  return value;
}
