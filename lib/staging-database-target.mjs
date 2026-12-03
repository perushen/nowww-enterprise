// This source-bound installation target is deliberately not configurable to
// another project/role/branch. A future target requires a reviewed code change.
export const STAGING_DATABASE_TARGET = Object.freeze({
  projectRef: "zrjnxfwehbitqwzerwli",
  vercelProjectId: "prj_T61z7R4Cknn3v7conSB8jUG0m4A1",
  repositoryOwner: "perushen",
  repositoryName: "nowww-enterprise",
  branch: "codex/paid-pilot-experience",
  host: "aws-1-eu-central-1.pooler.supabase.com",
  port: "5432",
  database: "postgres",
  role: "nowww_preview_20261025_a19b0472",
});
const refused = () => { throw new Error("Preview database installation refused: the requested deployment is not the reviewed isolated staging target."); };

/** @param {Readonly<Record<string, string | undefined>>} env */
export function validatedStagingDatabaseUrl(env) {
  if (env.VERCEL_ENV !== "preview" || env.VERCEL_PROJECT_ID !== STAGING_DATABASE_TARGET.vercelProjectId || env.VERCEL_GIT_REPO_OWNER !== STAGING_DATABASE_TARGET.repositoryOwner || env.VERCEL_GIT_REPO_SLUG !== STAGING_DATABASE_TARGET.repositoryName || env.VERCEL_GIT_COMMIT_REF !== STAGING_DATABASE_TARGET.branch || env.NOWWW_STAGING_SUPABASE_PROJECT_REF !== STAGING_DATABASE_TARGET.projectRef) return refused();
  let url;
  try { url = new URL(env.DATABASE_URL || ""); } catch { return refused(); }
  let username, password;
  try { username = decodeURIComponent(url.username); password = decodeURIComponent(url.password); } catch { return refused(); }
  if (url.protocol !== "postgresql:" || url.hostname !== STAGING_DATABASE_TARGET.host || url.port !== STAGING_DATABASE_TARGET.port || url.pathname !== `/${STAGING_DATABASE_TARGET.database}` || url.hash || username !== `${STAGING_DATABASE_TARGET.role}.${STAGING_DATABASE_TARGET.projectRef}` || password.length < 32) return refused();
  // Runtime pg uses its explicit certificate-verifying mode. Refuse duplicate
  // parameters and options that could override certificates or search paths.
  const entries = [...url.searchParams.entries()];
  if (entries.length !== 1 || entries[0][0] !== "sslmode" || entries[0][1] !== "verify-full") return refused();
  return url;
}

/** @param {Readonly<Record<string, string | undefined>>} env */
export function usesIsolatedStagingDatabase(env) {
  if (env.NOWWW_STAGING_SUPABASE_PROJECT_REF === STAGING_DATABASE_TARGET.projectRef || env.NOWWW_PREVIEW_MIGRATE === "true") return true;
  try {
    const url = new URL(env.DATABASE_URL || "");
    const username = decodeURIComponent(url.username);
    return username.includes(STAGING_DATABASE_TARGET.role) || username.includes(STAGING_DATABASE_TARGET.projectRef) || url.hostname === `db.${STAGING_DATABASE_TARGET.projectRef}.supabase.co`;
  } catch { return false; }
}
