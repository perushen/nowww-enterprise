import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
export function previewDatabaseMigrationPlan(env) {
  const enabled = env.NOWWW_PREVIEW_MIGRATE;
  if (enabled === undefined || enabled === "" || enabled === "false") return null;
  if (enabled !== "true" || env.VERCEL_ENV !== "preview" || env.VERCEL_PROJECT_ID !== STAGING_DATABASE_TARGET.vercelProjectId || env.VERCEL_GIT_REPO_OWNER !== STAGING_DATABASE_TARGET.repositoryOwner || env.VERCEL_GIT_REPO_SLUG !== STAGING_DATABASE_TARGET.repositoryName || env.VERCEL_GIT_COMMIT_REF !== STAGING_DATABASE_TARGET.branch || env.NOWWW_STAGING_SUPABASE_PROJECT_REF !== STAGING_DATABASE_TARGET.projectRef) return refused();
  let url;
  try { url = new URL(env.DATABASE_URL || ""); } catch { return refused(); }
  let username, password;
  try { username = decodeURIComponent(url.username); password = decodeURIComponent(url.password); } catch { return refused(); }
  if (url.protocol !== "postgresql:" || url.hostname !== STAGING_DATABASE_TARGET.host || url.port !== STAGING_DATABASE_TARGET.port || url.pathname !== `/${STAGING_DATABASE_TARGET.database}` || url.hash || username !== `${STAGING_DATABASE_TARGET.role}.${STAGING_DATABASE_TARGET.projectRef}` || password.length < 32) return refused();
  // Runtime pg uses its explicit certificate-verifying mode. Refuse duplicate
  // parameters and options that could override certificates or search paths.
  const entries = [...url.searchParams.entries()];
  if (entries.length !== 1 || entries[0][0] !== "sslmode" || entries[0][1] !== "verify-full") return refused();
  // The installed Prisma schema engine supports require + sslaccept=strict;
  // unlike its permissive default this verifies the server certificate. This
  // child-only URL does not change the application pg connection configuration.
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("sslaccept", "strict");
  return { migrationUrl: url.href };
}

/**
 * @param {Readonly<Record<string, string | undefined>>} [env]
 * @param {(command: string, args: string[], options: {cwd: string, env: Record<string, string | undefined>, stdio: "inherit", shell: false}) => {status: number | null, error?: unknown, signal?: string | null}} [execute]
 */
export function preparePreviewDatabase(env = process.env, execute = spawnSync) {
  const plan = previewDatabaseMigrationPlan(env);
  if (!plan) return { skipped: true };
  const root = fileURLToPath(new URL("../", import.meta.url));
  // Resolve the package's declared executable, not its JavaScript API/type
  // export (which is not the CLI, and varies with module conditions).
  const manifestPath = createRequire(import.meta.url).resolve("prisma/package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const cli = resolve(dirname(manifestPath), manifest.bin.prisma);
  let result;
  try {
    result = execute(process.execPath, [cli, "migrate", "deploy", "--schema", fileURLToPath(new URL("../prisma/schema.prisma", import.meta.url))], { cwd: root, env: { ...env, DATABASE_URL: plan.migrationUrl }, stdio: "inherit", shell: false });
  } catch {
    // Child/provider errors may contain a URL or password. Never relay them.
    throw new Error("Preview migration deployment failed; the build cannot continue.");
  }
  if (result.error || result.signal || result.status !== 0) throw new Error("Preview migration deployment failed; the build cannot continue.");
  return { skipped: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { preparePreviewDatabase(); }
  catch (error) {
    console.error(error instanceof Error ? error.message : "Preview migration deployment failed.");
    process.exitCode = 1;
  }
}
