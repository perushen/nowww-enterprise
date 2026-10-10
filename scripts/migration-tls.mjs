import { X509Certificate } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MigrationSafetyError } from "./migration-safety.mjs";

/** Use only a CA exported from the independently verified provider dashboard.
 * It is a public certificate, never a private key or a server-supplied trust hint.
 * @param {URL} validatedUrl
 * @param {Record<string, string | undefined>} env
 */
export function prepareMigrationTls(validatedUrl, env) {
  const url = new URL(validatedUrl);
  const raw = env.MIGRATION_DB_CA_CERT;
  if (!raw) return { ssl: { rejectUnauthorized: true }, url, cleanup() {} };
  const invalid = () => { throw new MigrationSafetyError("Database CA must be one valid, current PEM CA certificate exported from the verified provider dashboard. No certificate content was logged."); };
  const pem = raw.trim();
  if (pem.length > 16384 || !/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END CERTIFICATE-----$/.test(pem)) invalid();
  try {
    const certificate = new X509Certificate(pem);
    const now = Date.now();
    const from = Date.parse(certificate.validFrom), to = Date.parse(certificate.validTo);
    if (!certificate.ca || !Number.isFinite(from) || !Number.isFinite(to) || now < from || now > to) invalid();
  } catch { invalid(); }
  // Prisma's schema engine uses sslcert; pg receives an explicit CA and keeps
  // hostname verification enabled. URL parameters cannot select a file path.
  const directory = mkdtempSync(join(tmpdir(), "nowww-db-ca-"));
  try {
    const path = join(directory, "provider-ca.pem");
    writeFileSync(path, `${pem}\n`, { mode: 0o600, flag: "wx" });
    url.searchParams.set("sslcert", path);
    return { ssl: { rejectUnauthorized: true, ca: pem }, url, cleanup() { rmSync(directory, { recursive: true, force: true }); } };
  } catch {
    rmSync(directory, { recursive: true, force: true });
    throw new MigrationSafetyError("Preparing the private database CA file failed. No certificate content was logged.");
  }
}
