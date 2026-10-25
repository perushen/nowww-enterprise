import { STAGING_DATABASE_TARGET, usesIsolatedStagingDatabase, validatedStagingDatabaseUrl } from "./staging-database-target.mjs";
import { trustedStagingCaBundle } from "./staging-database-ca.server.mjs";

/** @param {Readonly<Record<string, string | undefined>>} [env] */
export function postgresConnectionOptions(env = process.env) {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  if (!usesIsolatedStagingDatabase(env)) return { connectionString };
  const url = validatedStagingDatabaseUrl(env);
  // pg parses connectionString after sibling options. Keeping sslmode there
  // would silently replace our explicit CA object, so remove it only after
  // the complete reviewed staging URL and deployment context have validated.
  url.searchParams.delete("sslmode");
  return { connectionString: url.href, ssl: { ca: trustedStagingCaBundle(), rejectUnauthorized: true, servername: STAGING_DATABASE_TARGET.host } };
}
