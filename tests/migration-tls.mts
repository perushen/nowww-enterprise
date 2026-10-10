import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { connect, createServer, type ConnectionOptions } from "node:tls";
import { prepareMigrationTls } from "../scripts/migration-tls.mjs";
import { validateMigrationConnection } from "../scripts/migration-safety.mjs";

// Locally generated, disposable certificates. No provider, secret or network
// account access is used; actual TLS handshakes run only on loopback.
const fixture = mkdtempSync(join(tmpdir(), "nowww-test-ca-"));
after(() => rmSync(fixture, {recursive:true, force:true}));
const openssl = (args: string[]) => execFileSync("openssl", args, {cwd:fixture, stdio:"pipe", timeout:15000});
openssl(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2", "-subj", "/CN=NOWWW disposable test CA", "-addext", "basicConstraints=critical,CA:TRUE"]);
openssl(["req", "-newkey", "rsa:2048", "-nodes", "-keyout", "server.key", "-out", "server.csr", "-subj", "/CN=localhost"]);
writeFileSync(join(fixture,"extensions"), "basicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n");
openssl(["x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-out", "server.pem", "-days", "1", "-extfile", "extensions"]);
const ca = readFileSync(join(fixture,"ca.pem"), "utf8");
const url = new URL("postgresql://synthetic:synthetic@verified.example:5432/postgres?sslmode=require&sslaccept=strict");

test("default system trust remains strict and creates no certificate path", () => {
  const prepared = prepareMigrationTls(url, {});
  assert.deepEqual(prepared.ssl, {rejectUnauthorized:true});
  assert.equal(prepared.url.toString(), url.toString());
  prepared.cleanup();
});
test("valid provider CA is shared by strict pg and a private Prisma file, then removed", () => {
  const prepared = prepareMigrationTls(url, {MIGRATION_DB_CA_CERT:ca});
  const path = prepared.url.searchParams.get("sslcert")!;
  try {
    assert.equal(prepared.ssl.rejectUnauthorized, true);
    assert.equal(prepared.ssl.ca, ca.trim());
    assert.equal(readFileSync(path,"utf8"), ca);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(statSync(join(path,"..")).mode & 0o777, 0o700);
    assert.equal(prepared.url.searchParams.get("sslaccept"), "strict");
    assert.equal(prepared.url.hostname, url.hostname);
    assert.equal(url.searchParams.has("sslcert"),false);
  } finally { prepared.cleanup(); }
  assert.equal(existsSync(path),false);
  prepared.cleanup();
});
test("malformed, leaf, bundled, private-key and oversized CA values fail without echo", () => {
  for (const raw of ["private-value", `${ca}private-value`, `${ca}${ca}`, readFileSync(join(fixture,"server.pem"),"utf8"), readFileSync(join(fixture,"ca.key"),"utf8"), "x".repeat(16385)]) {
    assert.throws(() => prepareMigrationTls(url,{MIGRATION_DB_CA_CERT:raw}), error => {
      assert.match(String(error), /valid, current PEM CA certificate/);
      assert.doesNotMatch(String(error), /private-value|BEGIN|localhost|disposable/);
      return true;
    });
  }
});
test("connection parameters cannot provide an arbitrary certificate file", () => {
  for (const name of ["sslcert", "sslrootcert", "sslidentity"]) assert.throws(() => validateMigrationConnection({DIRECT_URL:`${url}&${name}=%2Fprivate%2Ffile`,MIGRATION_DB_HOST:url.hostname,MIGRATION_DB_NAME:"postgres",MIGRATION_DB_USER:"synthetic"}));
});
test("CA is refused before and after its validity window using a controlled clock", t => {
  const realNow = Date.now();
  for (const now of [realNow - 86400000, realNow + 7 * 86400000]) {
    t.mock.method(Date, "now", () => now);
    try { assert.throws(() => prepareMigrationTls(url,{MIGRATION_DB_CA_CERT:ca}), /valid, current PEM CA certificate/); }
    finally { t.mock.restoreAll(); }
  }
});

async function handshake(options: ConnectionOptions) {
  const server = createServer({key:readFileSync(join(fixture,"server.key")), cert:readFileSync(join(fixture,"server.pem"))}, socket => socket.end());
  // Rejected client certificates produce expected server-side errors.
  server.on("tlsClientError", () => undefined);
  await new Promise<void>(resolve => server.listen(0,"127.0.0.1",resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  try {
    await new Promise<void>((resolve,reject) => {
      const socket = connect({host:"127.0.0.1",port:address.port,servername:"localhost",...options});
      socket.setTimeout(3000,() => socket.destroy(new Error("loopback TLS timeout")));
      socket.once("error",reject);
      socket.once("secureConnect",() => { try { assert.equal(socket.authorized,true); resolve(); } catch(error) {reject(error);} finally {socket.destroy();} });
    });
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
test("configured CA actually verifies a matching TLS server", async () => {
  const prepared = prepareMigrationTls(url,{MIGRATION_DB_CA_CERT:ca});
  try { await handshake(prepared.ssl); } finally { prepared.cleanup(); }
});
test("strict TLS still rejects an untrusted server", async () => {
  await assert.rejects(handshake(prepareMigrationTls(url,{}).ssl));
});
test("trusted CA does not bypass hostname verification", async () => {
  const prepared = prepareMigrationTls(url,{MIGRATION_DB_CA_CERT:ca});
  const path = prepared.url.searchParams.get("sslcert")!;
  try { await assert.rejects(handshake({...prepared.ssl,servername:"wrong.example"}), {code:"ERR_TLS_CERT_ALTNAME_INVALID"}); } finally { prepared.cleanup(); }
  assert.equal(existsSync(path),false);
});
test("both hosted workflows supply only environment-scoped CA and both runners clean up", () => {
  for (const name of ["migrate", "supabase-policies"]) assert.match(readFileSync(`.github/workflows/${name}.yml`,"utf8"), /MIGRATION_DB_CA_CERT: \$\{\{ vars\.MIGRATION_DB_CA_CERT \}\}/);
  for (const name of ["migration", "supabase-policy"]) {
    const runner = readFileSync(`scripts/${name}-runner.mts`,"utf8");
    assert.match(runner,/prepareMigrationTls\(url, process\.env\)/);
    assert.match(runner,/finally \{ tls\.cleanup\(\); \}/);
    assert.match(runner,/ssl: tls\.ssl/);
    assert.doesNotMatch(runner,/rejectUnauthorized: false|accept_invalid_certs/);
  }
  assert.match(readFileSync("scripts/migration-runner.mts","utf8"),/DIRECT_URL: tls\.url\.toString\(\)/);
});
