import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validatePolicyDispatch } from "../scripts/supabase-policy-safety.mjs";
import { assessPolicyChecks, performPolicyOperation } from "../scripts/supabase-policy-operation";

const valid = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/policy-review", INPUT_TARGET: "staging", INPUT_MODE: "status" };
const clean = { rows: [{ problem: "ok_marker" }] };

test("policies: manual staging status works without database credentials", () => {
  assert.deepEqual(validatePolicyDispatch(valid), { target: "staging", mode: "status" });
});
for (const [key, value] of Object.entries({ GITHUB_EVENT_NAME: "pull_request", INPUT_TARGET: "production\nother=evil", INPUT_MODE: "deploy" })) {
  test(`policies: invalid ${key} fails closed`, () => assert.throws(() => validatePolicyDispatch({ ...valid, [key]: value })));
}
for (const mode of ["status", "apply"]) {
  test(`policies: production ${mode} requires main even with confirmation`, () => assert.throws(() => validatePolicyDispatch({ ...valid, INPUT_TARGET: "production", INPUT_MODE: mode, INPUT_CONFIRM: "apply the production supabase policies" }), /main/));
}
for (const target of ["staging", "production"]) {
  test(`policies: ${target} apply requires its exact confirmation`, () => {
    const request = { ...valid, GITHUB_REF: "refs/heads/main", INPUT_TARGET: target, INPUT_MODE: "apply" };
    for (const confirm of [undefined, "apply the supabase policies", `apply the ${target === "staging" ? "production" : "staging"} supabase policies`, `apply the ${target} supabase policies\n`]) {
      assert.throws(() => validatePolicyDispatch({ ...request, INPUT_CONFIRM: confirm }), /confirmation/);
    }
    assert.deepEqual(validatePolicyDispatch({ ...request, INPUT_CONFIRM: `apply the ${target} supabase policies` }), { target, mode: "apply" });
  });
}

test("policies: hostile confirmation is never evaluated or written to workflow outputs", () => {
  const dir = mkdtempSync(join(tmpdir(), "nowww-policy-test-"));
  try {
    const marker = join(dir, "should-not-exist");
    const output = join(dir, "output");
    const child = spawnSync(process.execPath, ["scripts/supabase-policy-safety.mjs"], { encoding: "utf8", env: { ...process.env, ...valid, INPUT_MODE: "apply", INPUT_CONFIRM: `\"; $(touch ${marker}); echo leaked-secret`, GITHUB_OUTPUT: output } });
    assert.equal(child.status, 1);
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(output), false);
    assert.doesNotMatch(child.stdout + child.stderr, /leaked-secret|touch/);
    const accepted = spawnSync(process.execPath, ["scripts/supabase-policy-safety.mjs"], { encoding: "utf8", env: { ...process.env, ...valid, INPUT_CONFIRM: `$(touch ${marker})`, GITHUB_OUTPUT: output } });
    assert.equal(accepted.status, 0);
    assert.equal(existsSync(marker), false);
    assert.equal(readFileSync(output, "utf8"), "target=staging\nmode=status\n");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

for (const mode of ["status", "apply"]) {
  test(`policies: ${mode} runner refuses malformed secrets without disclosing them`, () => {
    const child = spawnSync(process.execPath, ["--import", "tsx", "scripts/supabase-policy-runner.mts"], { encoding: "utf8", timeout: 15000, env: { ...process.env, ...valid, INPUT_MODE: mode, INPUT_CONFIRM: "apply the staging supabase policies", DIRECT_URL: "postgresql://synthetic-policy-user:private-policy-password@broken host/postgres?sslmode=require" } });
    assert.equal(child.status, 1);
    assert.doesNotMatch(child.stdout + child.stderr, /synthetic-policy-user|private-policy-password|broken host|postgresql:\/\//);
    assert.match(child.stderr, /valid PostgreSQL URI/);
  });
}
test("policies: runner rejects unconfirmed apply before accessing the URL", () => {
  const child = spawnSync(process.execPath, ["--import", "tsx", "scripts/supabase-policy-runner.mts"], { encoding: "utf8", timeout: 15000, env: { ...process.env, ...valid, INPUT_MODE: "apply", INPUT_CONFIRM: "wrong", DIRECT_URL: "malformed" } });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /confirmation/);
  assert.doesNotMatch(child.stderr, /URI|malformed/);
});

for (const result of [null, [], {}, { rows: [] }, { rows: [{ problem: "ok_marker" }, { problem: "ok_marker" }] }, { rows: [{ problem: 42 }] }, { rows: [{ problem: "ok_marker", other: "bad" }] }, { rows: [{ problem: "" }] }]) {
  test(`policies: malformed verification ${JSON.stringify(result)} is refused`, () => assert.throws(() => assessPolicyChecks(result)));
}
test("policies: check results preserve truthful problem counts without returning raw details", () => {
  assert.deepEqual(assessPolicyChecks(clean), { correct: true, problemCount: 0 });
  assert.deepEqual(assessPolicyChecks({ rows: [...clean.rows, { problem: "recursive_policy: hostile-name" }] }), { correct: false, problemCount: 1 });
});

function fake(checkResult: unknown = clean, failSql?: string, rollbackFails = false) {
  const statements: string[] = [];
  const client = { async query(sql: string) {
    statements.push(sql);
    if (sql === failSql || (rollbackFails && sql === "ROLLBACK")) throw new Error("private provider detail");
    return sql === "fixed-check" ? checkResult : { rows: [] };
  } };
  return { client, statements };
}
test("policies: status is a repeatable read-only snapshot and never executes supplied apply SQL", async () => {
  const { client, statements } = fake({ rows: [...clean.rows, { problem: "missing" }] });
  assert.deepEqual(await performPolicyOperation(client, "status", "fixed-check", "dangerous-apply"), { correct: false, problemCount: 1 });
  assert.equal(statements[0], "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  assert.equal(statements.at(-1), "COMMIT");
  assert.ok(!statements.includes("dangerous-apply"));
  assert.ok(!statements.some(sql => sql.includes("advisory")));
});
test("policies: apply commits only after apply and verification inside one transaction", async () => {
  const { client, statements } = fake();
  assert.deepEqual(await performPolicyOperation(client, "apply", "fixed-check", "fixed-apply"), { correct: true, problemCount: 0 });
  assert.equal(statements[0], "BEGIN");
  assert.ok(statements.includes("SELECT pg_advisory_xact_lock(723801, 2)"));
  assert.deepEqual(statements.slice(-3), ["fixed-apply", "fixed-check", "COMMIT"]);
});
for (const fault of ["fixed-apply", "fixed-check", "COMMIT"]) {
  test(`policies: ${fault} error rolls back and cannot report success`, async () => {
    const { client, statements } = fake(clean, fault);
    await assert.rejects(performPolicyOperation(client, "apply", "fixed-check", "fixed-apply"), /private provider detail/);
    assert.equal(statements.at(-1), "ROLLBACK");
    if (fault !== "COMMIT") assert.ok(!statements.includes("COMMIT"));
  });
}
test("policies: failed verification rolls back all application statements", async () => {
  const { client, statements } = fake({ rows: [...clean.rows, { problem: "unexpected" }] });
  await assert.rejects(performPolicyOperation(client, "apply", "fixed-check", "fixed-apply"), /entire apply was rolled back/);
  assert.equal(statements.at(-1), "ROLLBACK");
  assert.ok(!statements.includes("COMMIT"));
});
test("policies: malformed check output rolls back status and retains original error if rollback fails", async () => {
  const { client, statements } = fake({ rows: [] }, undefined, true);
  await assert.rejects(performPolicyOperation(client, "status", "fixed-check"), /self-test/);
  assert.equal(statements.at(-1), "ROLLBACK");
});
test("policies: empty committed SQL is refused before starting a transaction", async () => {
  const { client, statements } = fake();
  await assert.rejects(performPolicyOperation(client, "apply", "fixed-check", " "), /Committed/);
  await assert.rejects(performPolicyOperation(client, "status", " "), /Committed/);
  assert.deepEqual(statements, []);
});
test("policies: workflow separates dispatch/dependencies from credentials and uses fixed commands", () => {
  const workflow = readFileSync(".github/workflows/supabase-policies.yml", "utf8");
  const validator = workflow.split("  policies:")[0];
  assert.doesNotMatch(validator, /secrets\.|DIRECT_URL|MIGRATION_DB_|environment:/);
  assert.match(workflow, /default: staging/);
  assert.match(workflow, /default: status/);
  assert.match(workflow, /environment: \$\{\{ needs\.validate\.outputs\.target \}\}/);
  assert.match(workflow, /run: npm ci --ignore-scripts/);
  assert.equal((workflow.match(/persist-credentials: false/g) ?? []).length, 2);
  assert.doesNotMatch(workflow, /SUPABASE_DB_URL|psql|run:.*\$\{\{/);
  assert.match(workflow, /run: node --import tsx scripts\/supabase-policy-runner\.mts\n        env:/);
  assert.match(workflow, /DIRECT_URL: \$\{\{ secrets\.DIRECT_URL \}\}/);
  const runner = readFileSync("scripts/supabase-policy-runner.mts", "utf8");
  assert.match(runner, /validateMigrationConnection\(process\.env\)/);
  assert.match(runner, /ssl: tls\.ssl/);
  assert.match(readFileSync("scripts/migration-tls.mjs", "utf8"), /rejectUnauthorized: true/);
  assert.doesNotMatch(runner, /connectionString:|execFile|execSync/);
  assert.match(runner, /error instanceof MigrationSafetyError \? error\.message : "Policy operation failed;/);
  assert.match(runner, /process\.exitCode = policyResultExitCode\(result\)/);
});
test("policies: actual status verdict process fails on drift and succeeds only on passed checks", () => {
  const dir = mkdtempSync(join(tmpdir(), "nowww-policy-verdict-"));
  try {
    // A real .mts entry point follows the runner's tsx loading path. Node 22's
    // native ESM eval cannot discover named exports from tsx's CJS .ts module.
    const entry = join(dir, "verdict.mts");
    const operation = new URL("../scripts/supabase-policy-operation.ts", import.meta.url).href;
    writeFileSync(entry, `import { assessPolicyChecks, policyResultExitCode } from ${JSON.stringify(operation)}; const rows = JSON.parse(process.env.SYNTHETIC_POLICY_CHECK_ROWS); process.exitCode = policyResultExitCode(assessPolicyChecks({rows}));\n`);
    for (const [rows, expected] of [[clean.rows, 0], [[...clean.rows, { problem: "synthetic-drift" }], 1]] as const) {
      const child = spawnSync(process.execPath, ["--import", "tsx", entry], { encoding: "utf8", timeout: 15000, env: { ...process.env, SYNTHETIC_POLICY_CHECK_ROWS: JSON.stringify(rows) } });
      assert.equal(child.status, expected, child.stderr);
      assert.equal(child.stderr, "");
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("policies: provider connection failures never disclose URI, user, password or host", () => {
  const child = spawnSync(process.execPath, ["--import", "tsx", "scripts/supabase-policy-runner.mts"], { encoding: "utf8", timeout: 20000, env: { ...process.env, ...valid,
    DIRECT_URL: "postgresql://synthetic-policy-user:private-policy-password@synthetic-policy-host.invalid:5432/postgres?sslmode=require",
    MIGRATION_DB_HOST: "synthetic-policy-host.invalid", MIGRATION_DB_NAME: "postgres", MIGRATION_DB_USER: "synthetic-policy-user",
  } });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /Policy operation failed;/);
  assert.doesNotMatch(child.stdout + child.stderr, /synthetic-policy-user|private-policy-password|synthetic-policy-host|ENOTFOUND|postgresql:\/\//);
});
