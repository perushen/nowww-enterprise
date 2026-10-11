import { MigrationSafetyError } from "./migration-safety.mjs";

type PolicyClient = { query(sql: string): Promise<unknown> };
export type PolicyMode = "status" | "apply";

/** A missing/malformed self-test result must never be mistaken for success. */
export function assessPolicyChecks(result: unknown) {
  if (!result || typeof result !== "object" || Array.isArray(result) || !("rows" in result) || !Array.isArray(result.rows)) {
    throw new MigrationSafetyError("Policy verification returned an invalid result.");
  }
  const problems: string[] = [];
  for (const row of result.rows) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 1 || typeof row.problem !== "string" || row.problem.length === 0) {
      throw new MigrationSafetyError("Policy verification returned an invalid row.");
    }
    problems.push(row.problem);
  }
  if (problems.filter(problem => problem === "ok_marker").length !== 1) {
    throw new MigrationSafetyError("Policy verification self-test failed.");
  }
  const problemCount = problems.filter(problem => problem !== "ok_marker").length;
  return { correct: problemCount === 0, problemCount };
}

/** A read-only inspection reporting drift must not produce a green CI verdict. */
export function policyResultExitCode(result: ReturnType<typeof assessPolicyChecks>): 0 | 1 {
  return result.correct ? 0 : 1;
}

/** Fixed repository SQL only in the runner. Status never receives apply SQL. */
export async function performPolicyOperation(client: PolicyClient, mode: PolicyMode, checkSql: string, applySql?: string) {
  if (mode !== "status" && mode !== "apply") throw new MigrationSafetyError("Select status or apply.");
  if (!checkSql.trim() || (mode === "apply" && !applySql?.trim())) throw new MigrationSafetyError("Committed policy SQL is required.");
  await client.query(mode === "status" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
  try {
    await client.query("SET LOCAL statement_timeout = '60s'");
    await client.query("SET LOCAL lock_timeout = '10s'");
    if (mode === "apply") {
      // Serialises this runner's applies even outside GitHub concurrency.
      await client.query("SELECT pg_advisory_xact_lock(723801, 2)");
      await client.query(applySql!);
    }
    const result = assessPolicyChecks(await client.query(checkSql));
    if (mode === "apply" && !result.correct) throw new MigrationSafetyError("Policy verification found problems; the entire apply was rolled back.");
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
