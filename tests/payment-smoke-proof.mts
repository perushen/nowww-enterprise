import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const workflow = readFileSync(new URL("../.github/workflows/smoke-payment.yml", import.meta.url), "utf8");
const summaryStep = workflow.slice(workflow.indexOf("      - name: Say what this proved"));
const shell = summaryStep.slice(summaryStep.indexOf("        run: |") + "        run: |".length)
  .split("\n").map(line => line.replace(/^          /, "")).join("\n");

test("payment smoke reports provider proof only when the actual smoke step succeeds", () => {
  assert.match(summaryStep, /SMOKE_OUTCOME: \$\{\{ steps\.smoke\.outcome \}\}/);
  assert.match(workflow, /- name: Smoke the charge path\n\s+id: smoke\n/);
  const folder = mkdtempSync(join(tmpdir(), "nowww-payment-summary-"));
  try {
    for (const outcome of ["success", "failure", "skipped", "cancelled", ""]) {
      const path = join(folder, `${outcome || "absent"}.md`);
      const result = spawnSync("bash", ["-e", "-c", shell], {
        env: { ...process.env, SMOKE_OUTCOME: outcome, GITHUB_STEP_SUMMARY: path }, encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      const summary = readFileSync(path, "utf8");
      if (outcome === "success") {
        assert.match(summary, /successfully initialised an unpaid test transaction/);
        assert.match(summary, /not signed-webhook, fulfilment or pilot-readiness proof/);
      } else {
        assert.match(summary, /No payment-path proof was established/);
        assert.doesNotMatch(summary, /successfully initialised/);
      }
    }
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
