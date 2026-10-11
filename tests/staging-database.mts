import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { connect, createServer, type ConnectionOptions } from "node:tls";
import { Client } from "pg";
import { runtimeDatabaseConfig, stagingDatabaseTls } from "../lib/staging-database";
import { PILOT_STAGING_PROJECT_REF } from "../lib/staging-isolation";

const fixture = mkdtempSync(join(tmpdir(), "nowww-runtime-tls-"));
after(() => rmSync(fixture, { recursive: true, force: true }));
const openssl = (args: string[]) => execFileSync("openssl", args, { cwd: fixture, stdio: "pipe", timeout: 15000 });
openssl(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2", "-subj", "/CN=Disposable runtime CA", "-addext", "basicConstraints=critical,CA:TRUE"]);
openssl(["req", "-newkey", "rsa:2048", "-nodes", "-keyout", "server.key", "-out", "server.csr", "-subj", "/CN=localhost"]);
writeFileSync(join(fixture, "extensions"), "basicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n");
openssl(["x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-out", "server.pem", "-days", "1", "-extfile", "extensions"]);
const ca = readFileSync(join(fixture, "ca.pem"), "utf8");
const ref = PILOT_STAGING_PROJECT_REF;
const clean = () => ({ VERCEL_ENV: "preview", NOWWW_STAGING_SUPABASE_PROJECT_REF: ref, NOWWW_STAGING_DB_CA_CERT: ca,
  DATABASE_URL: `postgresql://postgres.${ref}:synthetic%2540password@aws-1-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require`,
});

test("preview retains provider trust in the actual pg driver's effective connection options", () => {
  const config = runtimeDatabaseConfig(clean());
  assert.equal(config.connectionString, undefined);
  assert.equal(config.password, "synthetic%40password");
  assert.equal(config.host, "aws-1-eu-central-1.pooler.supabase.com");
  const client = new Client(config) as unknown as { connectionParameters: { ssl: ConnectionOptions } };
  assert.equal(client.connectionParameters.ssl.ca, ca.trim());
  assert.equal(client.connectionParameters.ssl.rejectUnauthorized, true);
  assert.equal(client.connectionParameters.ssl.checkServerIdentity, undefined);
});
test("preview refuses a missing, malformed, bundled, leaf, private-key or stale CA without disclosure", () => {
  for (const raw of [undefined, "private-value", ca + ca, readFileSync(join(fixture, "server.pem"), "utf8"), readFileSync(join(fixture, "ca.key"), "utf8"), "x".repeat(16385)]) {
    assert.throws(() => runtimeDatabaseConfig({ ...clean(), NOWWW_STAGING_DB_CA_CERT: raw }), error => {
      assert.match(String(error), /valid, current provider CA/);
      assert.doesNotMatch(String(error), /private-value|BEGIN|synthetic/); return true;
    });
  }
  for (const now of [Date.now() - 86400_000, Date.now() + 7 * 86400_000, NaN]) {
    assert.throws(() => stagingDatabaseTls(ca, now), /valid, current provider CA/);
  }
});
test("a query cannot replace the CA or change hostname checks", () => {
  for (const query of ["&sslrootcert=/private/file", "&sslcert=/private/file", "&uselibpqcompat=true", "&sslmode=disable"]) {
    assert.throws(() => runtimeDatabaseConfig({ ...clean(), DATABASE_URL: clean().DATABASE_URL + query }), /Preview DATABASE_URL/);
  }
});
test("non-preview runtime constructor input is unchanged", () => {
  for (const target of [undefined, "production", "development"]) {
    assert.deepEqual(runtimeDatabaseConfig({ VERCEL_ENV: target, DATABASE_URL: "existing-url" }), { connectionString: "existing-url" });
  }
  assert.throws(() => runtimeDatabaseConfig({}), /DATABASE_URL is not set/);
});

test("preview original passwords round-trip once without trimming or interpreting percent sequences", () => {
  for (const password of ["pa@ss:/?#[]$&+", "literal%40sequence", "two spaces  ", " leading", "isiZulu-á-é-🇿🇦"]) {
    const config = runtimeDatabaseConfig({ ...clean(), DATABASE_URL: undefined, NOWWW_STAGING_DB_PASSWORD: password });
    assert.equal(config.password, password);
    assert.equal(config.user, `postgres.${ref}`);
    assert.equal(config.host, "aws-1-eu-central-1.pooler.supabase.com");
    assert.equal(config.port, 6543);
  }
});
test("raw preview password cannot be redirected by a foreign URI and is ignored in production", () => {
  const config = runtimeDatabaseConfig({ ...clean(), DATABASE_URL: "postgres://attacker@foreign.example/other", NOWWW_STAGING_DB_PASSWORD: "synthetic" });
  assert.equal(config.host, "aws-1-eu-central-1.pooler.supabase.com");
  assert.deepEqual(runtimeDatabaseConfig({ VERCEL_ENV: "production", DATABASE_URL: "existing-url", NOWWW_STAGING_DB_PASSWORD: "synthetic" }), { connectionString: "existing-url" });
});
test("invalid raw input never falls back to a second credential or exposes the credential", () => {
  for (const password of ["", "private-value\u0000", "private-value\ud800"]) {
    assert.throws(() => runtimeDatabaseConfig({ ...clean(), NOWWW_STAGING_DB_PASSWORD: password }), error => {
      assert.match(String(error), /Preview database password/); assert.doesNotMatch(String(error), /private-value/); return true;
    });
  }
});

async function handshake(options: ConnectionOptions) {
  const server = createServer({ key: readFileSync(join(fixture, "server.key")), cert: readFileSync(join(fixture, "server.pem")) }, socket => socket.end());
  server.on("tlsClientError", () => undefined);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert(address && typeof address !== "string");
  try {
    await new Promise<void>((resolve, reject) => {
      const socket = connect({ host: "127.0.0.1", port: address.port, servername: "localhost", ...options });
      socket.setTimeout(3000, () => socket.destroy(new Error("Loopback TLS timeout")));
      socket.once("error", reject);
      socket.once("secureConnect", () => { try { assert.equal(socket.authorized, true); resolve(); } catch (error) { reject(error); } finally { socket.destroy(); } });
    });
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
test("strict runtime TLS accepts a server signed by the reviewed trust root", async () => {
  await handshake(stagingDatabaseTls(ca));
});
test("strict runtime TLS rejects a server outside the trust root", async () => {
  await assert.rejects(handshake({ rejectUnauthorized: true }));
});
test("strict runtime TLS still rejects the wrong server hostname", async () => {
  await assert.rejects(handshake({ ...stagingDatabaseTls(ca), servername: "wrong.example" }), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
});
