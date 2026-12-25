import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = readdirSync(new URL("../tests/", import.meta.url))
  .filter(name => name.endsWith(".mts"))
  .sort()
  .map(name => fileURLToPath(new URL(`../tests/${name}`, import.meta.url)));

// Match the isolated unit job in GitHub CI without carrying its fixture scope
// into the next build or any application process. Expand files here so the
// command works in PowerShell as well as shells that expand globs. The Node
// 22+ isolated checkout route test uses module mocks only at provider
// boundaries; all .mts suites, including the real provider fixtures, run.
const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", "--import", "tsx", "--test", ...process.argv.slice(2), ...files], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "test",
    NOWWW_PILOT_MERCHANT_SCOPE: process.env.NOWWW_PILOT_MERCHANT_SCOPE ?? "all",
  },
});
if (result.error) throw result.error;
if (result.signal) process.kill(process.pid, result.signal);
process.exit(result.status ?? 1);
