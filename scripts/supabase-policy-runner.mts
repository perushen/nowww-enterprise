import { readFileSync } from "node:fs";
import { Client } from "pg";
import { MigrationSafetyError, validateMigrationConnection } from "./migration-safety.mjs";
import { validatePolicyDispatch } from "./supabase-policy-safety.mjs";
import { performPolicyOperation, policyResultExitCode } from "./supabase-policy-operation";
import { prepareMigrationTls } from "./migration-tls.mjs";

async function run() {
  const request = validatePolicyDispatch(process.env);
  const url = validateMigrationConnection(process.env);
  const checkSql = readFileSync(new URL("../supabase/checks/policies-are-correct.sql", import.meta.url), "utf8");
  const applySql = request.mode === "apply" ? readFileSync(new URL("../supabase/APPLY_IN_DASHBOARD.sql", import.meta.url), "utf8") : undefined;
  const tls = prepareMigrationTls(url, process.env);
  try {
    // The URI is never passed to pg's connection-string parser: query parameters
    // cannot override the independently validated identity or TLS settings.
    const client = new Client({
      host: url.hostname, port: Number(url.port || "5432"),
      user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.slice(1)), ssl: tls.ssl,
      connectionTimeoutMillis: 15000, query_timeout: 75000, statement_timeout: 60000,
      application_name: "nowww-supabase-policy-runner",
    });
    try {
      await client.connect();
      const result = await performPolicyOperation(client, request.mode, checkSql, applySql);
      process.exitCode = policyResultExitCode(result);
      if (request.mode === "status") {
        console.log(`Read-only ${request.target} policy checks: ${result.correct ? "passed" : "problems found"}; problem count=${result.problemCount}. No policy changes were made.`);
      } else {
        console.log(`Atomic ${request.target} policy apply and verification committed successfully.`);
      }
    } finally { await client.end().catch(() => undefined); }
  } finally { tls.cleanup(); }
}

run().catch(error => {
  console.error(error instanceof MigrationSafetyError ? error.message : "Policy operation failed; review connectivity, platform prerequisites and access privately. No provider error text was logged.");
  process.exitCode = 1;
});
