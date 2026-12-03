import pg from "pg";
import { X509Certificate, createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { postgresConnectionOptions } from "../lib/staging-database-tls.mjs";
import { STAGING_DATABASE_TARGET, validatedStagingDatabaseUrl } from "../lib/staging-database-target.mjs";
import { STAGING_CA_PROVENANCE } from "../lib/staging-database-ca.server.mjs";

// Called only after pg has authenticated the peer using our pinned two-root
// trust set. The engine accepts one certificate, so select the actual issuer.
export function matchingStagingRoot(peerCertificates) {
  if (!Array.isArray(peerCertificates) || peerCertificates.length < 1 || peerCertificates.length > 16) throw new Error("Invalid staging TLS peer chain.");
  for (const peer of peerCertificates) {
    const certificate = new X509Certificate(peer);
    for (const anchor of STAGING_CA_PROVENANCE) {
      const root = new X509Certificate(anchor.pem);
      if (certificate.issuer === root.subject && certificate.verify(root.publicKey)) return anchor.sha256;
    }
  }
  throw new Error("Verified staging peer has no matching pinned issuer.");
}

/** @param {Readonly<Record<string, string | undefined>>} [env] */
export async function inspectPreviewDatabaseTls(env = process.env) {
  validatedStagingDatabaseUrl(env);
  const client = new pg.Client({ ...postgresConnectionOptions(env), connectionTimeoutMillis: 10000, query_timeout: 10000, statement_timeout: 10000, application_name: "nowww-staging-schema-preflight" });
  try {
    await client.connect();
    const stream = client.connection.stream;
    if (!stream.encrypted || stream.authorized !== true) throw new Error("Staging TLS peer was not authenticated.");
    const chain = []; const seen = new Set(); let peer = stream.getPeerCertificate(true);
    while (peer?.raw && chain.length < 16) {
      const digest = createHash("sha256").update(peer.raw).digest("hex");
      if (seen.has(digest)) break;
      seen.add(digest); chain.push(peer.raw); peer = peer.issuerCertificate;
    }
    const caSha256 = matchingStagingRoot(chain);
    await client.query("BEGIN TRANSACTION READ ONLY");
    const result = await client.query("SELECT current_user AS role, current_database() AS database, current_setting('transaction_read_only') AS read_only");
    if (result.rows.length !== 1 || result.rows[0].role !== STAGING_DATABASE_TARGET.role || result.rows[0].database !== STAGING_DATABASE_TARGET.database || result.rows[0].read_only !== "on") throw new Error("Staging database identity mismatch.");
    await client.query("COMMIT");
    return { readOnly: true, role: result.rows[0].role, database: result.rows[0].database, caSha256, tlsVerified: true };
  } finally { await client.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await inspectPreviewDatabaseTls())); }
  catch { console.error("Verified staging database preflight failed; no migration was started."); process.exitCode = 1; }
}
