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
// command works in PowerShell as well as shells that expand globs.
const testEnvironment = {
  ...process.env,
  NODE_ENV: "test",
  NOWWW_PILOT_MERCHANT_SCOPE: process.env.NOWWW_PILOT_MERCHANT_SCOPE ?? "all",
};
// Cloud onboarding can inject a real project's public auth configuration.
// Unit fixtures supply their own identity/provider seams, just as CI does;
// inheriting a hosted project silently switches those fixtures to network auth.
// Remove these only from the child. Auth-specific tests explicitly configure
// their synthetic provider, and the parent/build/application keep their values.
for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) {
  delete testEnvironment[key];
}
const result = spawnSync(process.execPath, ["--import", "tsx", "--test", ...process.argv.slice(2), ...files], {
  cwd: root,
  stdio: "inherit",
  env: testEnvironment,
});
if (result.error) throw result.error;
if (result.signal) process.kill(process.pid, result.signal);
process.exit(result.status ?? 1);
