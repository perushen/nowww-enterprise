/**
 * The sign-in providers, and what to say when one of them refuses.
 *
 * A list rather than a union repeated at each call site: the page renders from
 * this, so adding a provider is one entry and cannot get out of step with the
 * handler that opens it. X was missing entirely before this existed.
 *
 * `id` is Supabase's own name for the provider and is not always the brand:
 * X is still `twitter` to the API, and using `x` fails with an error that reads
 * as though the provider were merely disabled.
 */
export const OAUTH_PROVIDERS = [
  { id: "google", label: "Google" },
  { id: "apple", label: "Apple" },
  { id: "twitter", label: "X" },
] as const;

export type OAuthProviderId = (typeof OAUTH_PROVIDERS)[number]["id"];

export function providerLabel(id: OAuthProviderId): string {
  return OAUTH_PROVIDERS.find((p) => p.id === id)?.label ?? id;
}

/**
 * Why a provider did not open, in words a customer can act on.
 *
 * Everything used to collapse into "This sign-in provider is unavailable",
 * which is true of every cause and useful for none of them. The three are
 * genuinely different: one is a setting nobody has turned on, one is the
 * customer's own browser, and one is temporary.
 *
 * The provider is named because a customer who cannot sign in with Google can
 * usually sign in with something else, and will not think to try if the message
 * sounds like sign-in itself is down.
 */
export function oauthErrorMessage(id: OAuthProviderId, error: unknown): string {
  const label = providerLabel(id);
  const value = error as { message?: string; code?: string; status?: number } | null;
  const text = `${value?.message ?? ""} ${value?.code ?? ""}`.toLowerCase();

  // Supabase's answer when the provider has no client credentials configured.
  // It is not a customer problem and no amount of retrying changes it.
  if (/not enabled|unsupported provider|validation_failed/.test(text)) {
    return `${label} sign-in is not available yet. Use email, or another provider below.`;
  }
  // The popup or redirect was stopped before it began.
  if (/popup|blocked|window/.test(text)) {
    return `Your browser blocked the ${label} window. Allow pop-ups for this site, or use email sign-in.`;
  }
  if (value?.status === 429 || /rate/.test(text)) {
    return `Too many attempts. Wait a moment before trying ${label} again.`;
  }
  return `${label} sign-in could not be opened. Try again, or use email sign-in.`;
}
