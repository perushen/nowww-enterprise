import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export class MigrationSafetyError extends Error {}
/** @param {string} message @returns {never} */
const refuse = (message) => { throw new MigrationSafetyError(message); };

/** Fixed diagnostic categories only. Never interpolate provider fields, causes,
 * stack traces, messages, credentials, or connection strings into logs.
 * @param {unknown} error
 * @returns {string}
 */
export function describeMigrationFailure(error) {
  const fallback = "Migration inspection failed; review connectivity and access privately. No provider error text was logged.";
  if (!error || typeof error !== "object") return fallback;
  try {
    // Do not invoke getters on an untrusted error object.
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    if (code === "28P01") return "Database password authentication was rejected; verify the original database password and its one-time URL encoding privately. No provider error text was logged.";
    if (code === "28000") return "Database authentication or authorisation access was rejected; verify the configured role, project and provider access privately. No provider error text was logged.";
    if (code === "42501") return "Database role lacks required inspection access; review its privileges privately. No provider error text was logged.";
    if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "Database hostname resolution failed; verify the configured endpoint and DNS reachability. No provider error text was logged.";
    if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "EHOSTUNREACH" || code === "ENETUNREACH" || code === "EPIPE") return "Database network connection failed; review endpoint reachability and provider network restrictions. No provider error text was logged.";
    if (["SELF_SIGNED_CERT_IN_CHAIN", "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID"].includes(code)) return "Database TLS certificate validation failed; review the provider certificate chain and hostname. Certificate validation remains enabled. No provider error text was logged.";
    if (code === "57014") return "Database query was cancelled or exceeded its time limit; review inspection limits and cancellation privately. No provider error text was logged.";
    if (code === "ETIMEDOUT") return "Database connection or inspection timed out; review connectivity and query limits. No provider error text was logged.";
    const message = Object.getOwnPropertyDescriptor(error, "message")?.value;
    if (message === "timeout expired" || message === "Connection terminated due to connection timeout" || message === "Query read timeout") return "Database connection or inspection timed out; review connectivity and query limits. No provider error text was logged.";
  } catch { /* Malformed/proxied provider fields receive the generic verdict. */ }
  return fallback;
}

/** @param {Record<string, string | undefined>} env */
export function validateMigrationDispatch(env) {
  if (env.GITHUB_EVENT_NAME !== "workflow_dispatch") refuse("Only manual dispatch is allowed.");
  const target = env.INPUT_TARGET;
  const mode = env.INPUT_MODE;
  if (target !== "staging" && target !== "production") refuse("Select staging or production.");
  if (mode !== "status" && mode !== "deploy") refuse("Select status or deploy.");
  if (target === "production" && env.GITHUB_REF !== "refs/heads/main") refuse("Production requires the main branch.");
  if (mode === "deploy" && env.INPUT_CONFIRM !== `migrate the ${target} database`) refuse("Deploy requires the exact target-specific confirmation.");
  return { target, mode };
}

/** No credentials or parser/provider errors appear in errors.
 * @param {Record<string, string | undefined>} env
 */
export function validateMigrationConnection(env) {
  let raw = env.DIRECT_URL;
  // Staging operators can supply the original password privately instead of
  // constructing a URI. Never guess, trim, decode or fall back after rejection.
  if (env.MIGRATION_DB_PASSWORD) {
    if (env.INPUT_TARGET !== "staging") refuse("The separate password option is staging-only.");
    if (!env.MIGRATION_DB_HOST || !env.MIGRATION_DB_NAME || !env.MIGRATION_DB_USER) refuse("Configure all three independent migration identity variables.");
    if (/[\u0000\r\n]/.test(env.MIGRATION_DB_PASSWORD)) refuse("The staging database password cannot contain line breaks or NUL.");
    try {
      const assembled = new URL("postgresql://localhost:5432/postgres?sslmode=require");
      assembled.hostname = env.MIGRATION_DB_HOST;
      assembled.username = encodeURIComponent(env.MIGRATION_DB_USER);
      assembled.password = encodeURIComponent(env.MIGRATION_DB_PASSWORD);
      assembled.pathname = `/${encodeURIComponent(env.MIGRATION_DB_NAME)}`;
      raw = assembled.toString();
    } catch { refuse("The staging database credentials contain invalid characters."); }
  }
  if (!raw || /[\r\n]|YOUR[-_ ]PASSWORD|\[|\]/i.test(raw)) refuse("A complete DIRECT_URL secret is required.");
  let url;
  try { url = new URL(raw); } catch { refuse("DIRECT_URL must be a valid PostgreSQL URI."); }
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol)) refuse("DIRECT_URL must use PostgreSQL.");
  if (!url.username || !url.password || url.hash) refuse("DIRECT_URL needs credentials and no fragment.");
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) refuse("Hosted migrations cannot target localhost.");
  const port = url.port || "5432";
  if (port === "6543" || url.searchParams.get("pgbouncer") === "true") refuse("Transaction pooling cannot run migrations.");
  if (port !== "5432") refuse("Pilot migration endpoints must use the standard session/direct port.");
  if (url.hostname.includes("pooler") && !(url.hostname.endsWith(".pooler.supabase.com") && port === "5432")) refuse("Use a verified direct or session connection; no hostname is rewritten.");
  if (!["require", "verify-full"].includes(url.searchParams.get("sslmode") ?? "")) refuse("Hosted migration connections must require TLS.");
  const allowed = new Set(["sslmode", "sslaccept", "schema", "connect_timeout", "connection_limit", "pool_timeout", "application_name"]);
  const seen = new Set();
  for (const [key] of url.searchParams) {
    if (!allowed.has(key) || seen.has(key)) refuse("Unsupported or duplicate connection parameters require private review.");
    seen.add(key);
  }
  if (url.searchParams.has("sslaccept") && url.searchParams.get("sslaccept") !== "strict") refuse("Migration TLS must validate server certificates.");
  if (url.searchParams.has("schema") && url.searchParams.get("schema") !== "public") refuse("Only the public application schema is supported.");
  if (url.pathname.split("/").length !== 2) refuse("DIRECT_URL must name exactly one database path segment.");
  let name, user;
  try { name = decodeURIComponent(url.pathname.slice(1)); user = decodeURIComponent(url.username); decodeURIComponent(url.password); }
  catch { refuse("DIRECT_URL has invalid URI encoding."); }
  if (!env.MIGRATION_DB_HOST || !env.MIGRATION_DB_NAME || !env.MIGRATION_DB_USER) refuse("Configure all three independent migration identity variables.");
  if (url.hostname !== env.MIGRATION_DB_HOST || name !== env.MIGRATION_DB_NAME || user !== env.MIGRATION_DB_USER) refuse("The connection does not match this environment's database identity.");
  // Prisma's pinned schema engine recognises require, not verify-full, and
  // defaults certificate acceptance permissively. Always use its strict form.
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("sslaccept", "strict");
  return url;
}

/** @typedef {{ migration_name: string, checksum: string, finished_at: unknown, rolled_back_at: unknown }} HistoryRow */
/** @param {Map<string, string>} committed
 * @param {HistoryRow[]} rows
 * @param {boolean} historyExists
 * @param {number} publicRelations
 */
export function assessMigrationHistory(committed, rows, historyExists, publicRelations) {
  if (!historyExists && publicRelations !== 0) refuse("Non-empty application schema has no migration history; review its baseline manually.");
  const applied = new Set();
  for (const row of rows) {
    if (row.rolled_back_at !== null) continue;
    if (row.finished_at === null) refuse("An unfinished migration requires reviewed recovery before proceeding.");
    if (!committed.has(row.migration_name) || committed.get(row.migration_name) !== row.checksum) refuse("Migration history is unknown or differs from committed SQL.");
    if (applied.has(row.migration_name)) refuse("Duplicate active migration history requires manual review.");
    applied.add(row.migration_name);
  }
  const names = [...committed.keys()].sort();
  let pendingSeen = false;
  for (const name of names) {
    if (!applied.has(name)) pendingSeen = true;
    else if (pendingSeen) refuse("Applied migration history is not a prefix of this release.");
  }
  return { fresh: !historyExists, applied: applied.size, pending: names.filter(name => !applied.has(name)) };
}

// Built-ins only: this runs before dependencies or database credentials.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = validateMigrationDispatch(process.env);
    if (!process.env.GITHUB_OUTPUT) refuse("Missing workflow output destination.");
    appendFileSync(process.env.GITHUB_OUTPUT, `target=${result.target}\nmode=${result.mode}\n`);
    console.log(`Validated manual ${result.target} ${result.mode} request.`);
  } catch (error) {
    console.error(error instanceof MigrationSafetyError ? error.message : "Migration request validation failed.");
    process.exitCode = 1;
  }
}
