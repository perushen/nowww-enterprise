import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";
import { describeMigrationFailure, MigrationSafetyError, validateMigrationConnection, validateMigrationDispatch } from "./migration-safety.mjs";
import { inspectMigrationHistory } from "./migration-inspect";
import { prepareMigrationTls } from "./migration-tls.mjs";

async function run() {
  const request = validateMigrationDispatch(process.env);
  const url = validateMigrationConnection(process.env);
  const committed = new Map<string, string>();
  for (const name of readdirSync("prisma/migrations").sort()) {
    if (name === "migration_lock.toml") continue;
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new MigrationSafetyError("Invalid committed migration directory.");
    const sql = readFileSync(resolve("prisma/migrations", name, "migration.sql"));
    committed.set(name, createHash("sha256").update(sql).digest("hex"));
  }
  if (committed.size === 0) throw new MigrationSafetyError("No committed migrations found.");
  const tls = prepareMigrationTls(url, process.env);
  try {
    // Explicit fields prevent query parameters from overriding node-postgres
    // identity or SSL options. The URI is never passed to its connection parser.
    const client = new Client({ host: url.hostname, port: Number(url.port || "5432"), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)), ssl: tls.ssl, connectionTimeoutMillis: 15000, query_timeout: 15000, statement_timeout: 15000 });
    let history;
    try {
      await client.connect();
      history = await inspectMigrationHistory(client, committed);
    } finally { await client.end().catch(() => undefined); }
    console.log(`Validated ${request.target} database: ${history.applied} applied, ${history.pending.length} pending, fresh=${history.fresh}.`);
    const command = (label: string, args: string[]) => {
      try {
        // Fixed argv; no shell or CLI output (which can contain credentials).
        execFileSync(resolve("node_modules/.bin/prisma"), args, { env: { ...process.env, DIRECT_URL: tls.url.toString() }, stdio: "pipe", timeout: 300000, maxBuffer: 4 * 1024 * 1024 });
        console.log(`${label}: passed.`);
      } catch { throw new MigrationSafetyError(`${label} failed; review privately. No reset or automatic repair was attempted.`); }
    };
    if (request.mode === "status") {
      if (history.pending.length) console.log("Pending migrations reported only; no schema change or schema agreement asserted.");
      else command("Schema agreement", ["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"]);
      return;
    }
    command("Apply committed migrations", ["migrate", "deploy"]);
    command("Post-deploy migration status", ["migrate", "status"]);
    command("Post-deploy schema agreement", ["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"]);
  } finally { tls.cleanup(); }
}

run().catch(error => {
  console.error(error instanceof MigrationSafetyError ? error.message : describeMigrationFailure(error));
  process.exitCode = 1;
});
