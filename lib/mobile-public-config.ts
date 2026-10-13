/** Only the credentials intended for anonymous public clients may bootstrap mobile. */
export function mobilePublicConfig(config: { url: string; key: string } | null) {
  if (!config) return null;
  let url: URL;
  try {
    url = new URL(config.url);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      (url.pathname !== "/" && url.pathname !== "")) return null;
  } catch { return null; }

  if (config.key.startsWith("sb_publishable_")) {
    if (!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(config.key)) return null;
  } else {
    try {
      const parts = config.key.split(".");
      if (parts.length !== 3 || parts.some(part => !part)) return null;
      const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      if (claims.role !== "anon" || claims.iss !== "supabase" ||
        typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now()) return null;
      if (claims.ref && url.hostname.endsWith(".supabase.co") &&
        url.hostname !== `${claims.ref}.supabase.co`) return null;
    } catch { return null; }
  }
  return { supabaseUrl: url.origin, supabaseAnonKey: config.key };
}
