import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

export { STAGING_DATABASE_TARGET } from "../lib/staging-database-target.mjs";
import { STAGING_DATABASE_TARGET, validatedStagingDatabaseUrl } from "../lib/staging-database-target.mjs";
import { STAGING_CA_PROVENANCE, trustedStagingCaBundle } from "../lib/staging-database-ca.server.mjs";
/** @param {Readonly<Record<string, string | undefined>>} env */
export function previewDatabaseMigrationPlan(env) {
  const enabled = env.NOWWW_PREVIEW_MIGRATE;
  if (enabled === undefined || enabled === "" || enabled === "false") return null;
  if (enabled !== "true") throw new Error("Preview database installation refused: invalid migration flag.");
  const url = validatedStagingDatabaseUrl(env);
  // The installed Prisma schema engine supports require + sslaccept=strict;
  // unlike its permissive default this verifies the server certificate. This
  // child-only URL does not change the application pg connection configuration.
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("sslaccept", "strict");
  return { migrationUrl: url.href };
}

/**
 * @param {Readonly<Record<string, string | undefined>>} [env]
 * @param {(command: string, args: string[], options: {cwd: string, env: Record<string, string | undefined>, stdio: "inherit" | "pipe", shell: false, timeout?: number, encoding?: "utf8"}) => {status: number | null, error?: unknown, signal?: string | null, stdout?: string | Buffer}} [execute]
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
  let caDirectory;
  try {
    trustedStagingCaBundle();
    const probe = execute(process.execPath, [fileURLToPath(new URL("./inspect-preview-database-tls.mjs", import.meta.url))], { cwd: root, env: { ...env }, stdio: "pipe", shell: false, timeout: 30000, encoding: "utf8" });
    if (probe.error || probe.signal || probe.status !== 0) throw new Error("Verified staging preflight failed.");
    const proof = JSON.parse(probe.stdout?.toString() || "");
    const anchor = STAGING_CA_PROVENANCE.find(entry => entry.sha256 === proof.caSha256);
    if (!anchor || proof.role !== STAGING_DATABASE_TARGET.role || proof.database !== STAGING_DATABASE_TARGET.database || proof.tlsVerified !== true || proof.readOnly !== true) throw new Error("Verified staging preflight identity mismatch.");
    const bundle = anchor.pem;
    console.log(`Verified isolated staging database: role=${proof.role}, database=${proof.database}, readOnly=true, caSha256=${anchor.sha256}`);
    caDirectory = mkdtempSync(join(tmpdir(), "nowww-staging-ca-"));
    const caPath = join(caDirectory, "trusted-ca.pem");
    writeFileSync(caPath, bundle, { mode: 0o600 });
    const migrationUrl = new URL(plan.migrationUrl);
    migrationUrl.searchParams.set("sslcert", caPath);
    result = execute(process.execPath, [cli, "migrate", "deploy", "--schema", fileURLToPath(new URL("../prisma/schema.prisma", import.meta.url))], { cwd: root, env: { ...env, DATABASE_URL: migrationUrl.href }, stdio: "inherit", shell: false, timeout: 120000 });
  } catch {
    // Child/provider errors may contain a URL or password. Never relay them.
    throw new Error("Preview migration deployment failed; the build cannot continue.");
  } finally {
    if (caDirectory) rmSync(caDirectory, { recursive: true, force: true });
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
