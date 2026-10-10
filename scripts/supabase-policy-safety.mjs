import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { MigrationSafetyError } from "./migration-safety.mjs";

/** @param {Record<string, string | undefined>} env
 * @returns {{target: "staging" | "production", mode: "status" | "apply"}}
 */
export function validatePolicyDispatch(env) {
  if (env.GITHUB_EVENT_NAME !== "workflow_dispatch") throw new MigrationSafetyError("Only manual dispatch is allowed.");
  const target = env.INPUT_TARGET;
  const mode = env.INPUT_MODE;
  if (target !== "staging" && target !== "production") throw new MigrationSafetyError("Select staging or production.");
  if (mode !== "status" && mode !== "apply") throw new MigrationSafetyError("Select status or apply.");
  if (target === "production" && env.GITHUB_REF !== "refs/heads/main") throw new MigrationSafetyError("Production requires the main branch.");
  if (mode === "apply" && env.INPUT_CONFIRM !== `apply the ${target} supabase policies`) throw new MigrationSafetyError("Apply requires the exact target-specific confirmation.");
  return { target, mode };
}

// Built-ins only; dispatch values are data, never evaluated by a shell.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const request = validatePolicyDispatch(process.env);
    if (!process.env.GITHUB_OUTPUT) throw new MigrationSafetyError("Missing workflow output destination.");
    appendFileSync(process.env.GITHUB_OUTPUT, `target=${request.target}\nmode=${request.mode}\n`);
    console.log(`Validated manual ${request.target} ${request.mode} request.`);
  } catch (error) {
    console.error(error instanceof MigrationSafetyError ? error.message : "Policy request validation failed.");
    process.exitCode = 1;
  }
}
