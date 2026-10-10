import { mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { DEMO_JOURNEY, prepareDemoManifest } from "../lib/demo-preparation";

// Local files only: no dotenv, credentials, network, fixtures or commerce mutations.
try {
  const args = process.argv.slice(2);
  if (args.length < 3 || args.length > 4 || !isAbsolute(args[0])) throw new Error("Invalid arguments");
  const [directory, origin, sourceSha, scope] = args;
  const manifest = prepareDemoManifest(origin, sourceSha, scope);
  const root = resolve(directory);
  // Refuse operational evidence anywhere inside the checkout, including symlink aliases.
  const repository = await realpath(new URL("..", import.meta.url));
  const parent = await realpath(dirname(root));
  const inside = relative(repository, parent);
  if (inside === "" || (!inside.startsWith(`..${sep}`) && inside !== ".." && !isAbsolute(inside))) {
    throw new Error("Evidence belongs outside the repository");
  }
  // mkdir without recursive is exclusive. Existing evidence is never overwritten.
  await mkdir(root, { mode: 0o700 });
  await writeFile(resolve(root, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  await writeFile(resolve(root, "journey.json"), JSON.stringify({
    status: "NOT_RUN", sourceSha, origin: manifest.origin, scope: manifest.scope,
    steps: DEMO_JOURNEY.map((action, index) => ({ step: index + 1, action, status: "not-run", capturedAt: null, artifactRef: null })),
  }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  await writeFile(resolve(root, "README.md"), [
    "# NOWWW private demo rehearsal bundle", "", "Status: NOT RUN. Verdict: NO-GO — BLOCKERS REMAIN.", "",
    "These are empty capture forms. No deployment, merchant permission, price, payment, delivery or reviewed evidence has been established.",
    "Use the repository's NOWWW_DEMO_REHEARSAL.md and NOWWW_TRL7_PILOT_PLAN.md. Keep original sensitive recordings/exports restricted; store redacted, reviewed artifacts here.",
    "Fill deployedBuildSha only after verifying the actual deployment. Record the same order, quote and receipt across all roles. Each required proof needs its actual capture time, reviewer, relative artifact path and SHA-256.",
    "Run npm run demo:acceptance -- <absolute-manifest-path> <staging-origin> from the checkout. Exit zero means evidence completeness requiring independent review; it never certifies TRL or authorises a release.",
    "A first-merchant-web scope still needs recorded founder scope approval; preparation does not grant that approval. Sandbox evidence does not substantiate a TRL 7 operational payment.", "",
  ].join("\n"), { flag: "wx", mode: 0o600 });
  console.log("Prepared empty private capture forms. NOT RUN; NO-GO — BLOCKERS REMAIN.");
} catch {
  // Do not echo input strings, paths, credential-bearing origins or filesystem errors.
  console.error("Demo preparation failed. Use a new absolute directory outside the checkout, an isolated HTTPS staging origin, an exact candidate SHA and an optional documented scope. Existing files were not overwritten.");
  process.exitCode = 1;
}
