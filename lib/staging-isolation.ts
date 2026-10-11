type RuntimeEnv = Readonly<Record<string, string | undefined>>;

// This separate project was inspected before any hosted rehearsal was authorised.
// A different staging project requires a reviewed source/configuration change.
export const PILOT_STAGING_PROJECT_REF = "zrjnxfwehbitqwzerwli";
const poolerHost = "aws-1-eu-central-1.pooler.supabase.com";
const authOrigin = `https://${PILOT_STAGING_PROJECT_REF}.supabase.co`;

/** Original password input is server-only and preview-only. Encode once;
 * a literal percent sequence in a password must stay a literal sequence. */
export function runtimeDatabaseUrl(env: RuntimeEnv): string | undefined {
  if (env.VERCEL_ENV !== "preview" || env.NOWWW_STAGING_DB_PASSWORD === undefined) return env.DATABASE_URL;
  const password = env.NOWWW_STAGING_DB_PASSWORD;
  if (!password || password.includes("\u0000") || env.NOWWW_STAGING_SUPABASE_PROJECT_REF !== PILOT_STAGING_PROJECT_REF) {
    throw new Error("Preview database password or reviewed staging identity is missing or invalid; no credential was logged.");
  }
  try {
    const url = new URL(`postgresql://postgres.${PILOT_STAGING_PROJECT_REF}@${poolerHost}:6543/postgres?sslmode=require`);
    url.password = encodeURIComponent(password);
    return url.toString();
  } catch { throw new Error("Preview database password cannot be encoded; no credential was logged."); }
}

/** Fixed messages only: no URI, password, query value or provider response. */
export function previewAuthIsolationHazards(env: RuntimeEnv): string[] {
  if (env.VERCEL_ENV !== "preview") return [];
  const hazards: string[] = [];
  if (env.NOWWW_STAGING_SUPABASE_PROJECT_REF !== PILOT_STAGING_PROJECT_REF) {
    hazards.push("Preview requires the reviewed isolated staging project identity.");
  }
  if (env.NEXT_PUBLIC_SUPABASE_URL !== authOrigin) {
    hazards.push("Preview authentication must use the reviewed staging Supabase origin.");
  }
  return hazards;
}

/** Refuse a production/foreign database before constructing a runtime adapter. */
export function previewDatabaseIsolationHazards(env: RuntimeEnv): string[] {
  if (env.VERCEL_ENV !== "preview") return [];
  if (env.NOWWW_STAGING_SUPABASE_PROJECT_REF !== PILOT_STAGING_PROJECT_REF) {
    return ["Preview database access requires the reviewed isolated staging project identity."];
  }
  const refused = ["Preview DATABASE_URL must identify the reviewed staging database with TLS; no connection was opened."];
  let raw: string | undefined;
  try { raw = runtimeDatabaseUrl(env); } catch { return ["Preview database password or reviewed staging identity is missing or invalid; no connection was opened."]; }
  if (!raw || /[\s\u0000-\u001f\u007f]/u.test(raw)) return refused;
  try {
    const url = new URL(raw);
    const user = decodeURIComponent(url.username);
    const database = decodeURIComponent(url.pathname.slice(1));
    const directHost = `db.${PILOT_STAGING_PROJECT_REF}.supabase.co`;
    const identityMatches = url.hostname === poolerHost
      ? user === `postgres.${PILOT_STAGING_PROJECT_REF}`
      : url.hostname === directHost && user === "postgres";
    const supportedQuery = new Set(["sslmode", "pgbouncer", "connection_limit", "pool_timeout"]);
    const keys = [...url.searchParams.keys()];
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !identityMatches ||
        database !== "postgres" || !url.password || url.hash ||
        !["5432", "6543"].includes(url.port || "5432") ||
        !["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode") || "") ||
        keys.some(key => !supportedQuery.has(key)) || new Set(keys).size !== keys.length) return refused;
    // Validate encoding without decoding/re-encoding the connection string.
    decodeURIComponent(url.password);
    return [];
  } catch { return refused; }
}

export function deploymentEvidence(env: RuntimeEnv) {
  const environment = ["production", "preview", "development"].includes(env.VERCEL_ENV || "")
    ? env.VERCEL_ENV : null;
  const buildSha = env.VERCEL_GIT_COMMIT_SHA?.length === 40 && /^[a-f0-9]{40}$/.test(env.VERCEL_GIT_COMMIT_SHA)
    ? env.VERCEL_GIT_COMMIT_SHA : null;
  return { environment, buildSha };
}
