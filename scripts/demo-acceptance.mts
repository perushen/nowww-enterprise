import { readFile, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { evaluateDemoAcceptance, demoGatesForScope } from "../lib/demo-acceptance";

// Read-only: no dotenv, credentials, database client, fixture or payment writer.
try {
  const [manifestArg, originArg] = process.argv.slice(2);
  if (!manifestArg || !originArg) throw new Error("Usage: npm run demo:acceptance -- <manifest.json> <environment-origin>");
  const origin = new URL(originArg);
  if (origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/" ||
    (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)))) {
    throw new Error("Provide an HTTPS origin (or local HTTP) without credentials, path, query or fragment");
  }
  const manifestPath = await realpath(resolve(manifestArg));
  const raw = await readFile(manifestPath);
  if (raw.length > 256_000) throw new Error("Manifest is too large");
  const manifest = JSON.parse(raw.toString());
  if (manifest.origin !== origin.origin) throw new Error("Manifest origin does not match the environment being checked");
  const response = await fetch(new URL("/api/health", origin), { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Health HTTP ${response.status}`);
  const result = evaluateDemoAcceptance(manifest, await response.json());
  const root = dirname(manifestPath);
  for (const id of demoGatesForScope(manifest.scope)) {
    const proof = manifest.proofs?.[id];
    let ok = false;
    try {
      if (typeof proof?.artifactRef !== "string" || isAbsolute(proof.artifactRef)) throw new Error("Local relative artifact required");
      const path = await realpath(resolve(root, proof.artifactRef));
      const rel = relative(root, path);
      if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error("Artifact must stay inside the evidence bundle");
      const data = await readFile(path);
      ok = data.length > 0 && data.length <= 10_000_000 && createHash("sha256").update(data).digest("hex") === proof.sha256;
    } catch { /* An absent, changed or escaping artifact is unverified. */ }
    result.checks.push({ id: `${id}_artifact`, ok, detail: "Require a nonempty, unchanged, local evidence artifact; keep secrets and personal data out of the bundle" });
  }
  result.ok = result.checks.every(c => c.ok);
  result.status = result.ok ? "EVIDENCE_COMPLETE_REVIEW_REQUIRED" : "BLOCKED";
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
} catch (error) {
  const message = error instanceof Error ? error.message : "";
  console.error(/^(Usage:|Provide an HTTPS|Manifest |Health HTTP|Manifest is)/.test(message) ? message : "Demo evidence could not be checked. No changes were made.");
  process.exitCode = 1;
}
