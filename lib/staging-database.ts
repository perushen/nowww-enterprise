import { X509Certificate } from "node:crypto";
import type { PoolConfig } from "pg";
import { previewDatabaseIsolationHazards, runtimeDatabaseUrl } from "./staging-isolation";

type RuntimeEnv = Readonly<Record<string, string | undefined>>;

/** Provider CA comes from a reviewed dashboard/source, never a server error. */
export function stagingDatabaseTls(raw: string | undefined, now = Date.now()) {
  const invalid = () => { throw new Error("Preview database requires one valid, current provider CA certificate; no certificate content was logged."); };
  const pem = raw?.trim();
  if (!pem || pem.length > 16384 || !/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END CERTIFICATE-----$/.test(pem)) return invalid();
  try {
    const certificate = new X509Certificate(pem);
    const from = Date.parse(certificate.validFrom), to = Date.parse(certificate.validTo);
    if (!certificate.ca || !Number.isFinite(now) || !Number.isFinite(from) || !Number.isFinite(to) || now < from || now > to) return invalid();
  } catch { return invalid(); }
  return { rejectUnauthorized: true as const, ca: pem };
}

/** A pg URI's SSL query can replace an explicit CA. Preview passes fields,
 * not connectionString, retaining certificate and default hostname checks. */
export function runtimeDatabaseConfig(env: RuntimeEnv): PoolConfig {
  const connectionString = runtimeDatabaseUrl(env);
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  if (env.VERCEL_ENV !== "preview") return { connectionString };
  const hazards = previewDatabaseIsolationHazards(env);
  if (hazards.length) throw new Error(hazards.join(" "));
  const url = new URL(connectionString);
  return {
    host: url.hostname, port: Number(url.port || "5432"),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    ssl: stagingDatabaseTls(env.NOWWW_STAGING_DB_CA_CERT),
    connectionTimeoutMillis: 15000,
  };
}
