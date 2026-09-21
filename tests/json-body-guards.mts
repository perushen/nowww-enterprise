import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * A body that is valid JSON but not an object must be a 400, never a 500.
 *
 * `null`, `[]`, `"a"` and `7` are all valid JSON, so `await req.json()` returns
 * them without throwing and the surrounding catch never runs. Reaching a
 * property on `null` is then a TypeError, which an unwrapped route does not
 * catch and Next turns into a bare 500 — no request id, no message the caller
 * can act on, and an error in the log for something that was simply a malformed
 * request.
 *
 * tests/referral-route.mts exists because of exactly this bug on another route.
 * This is the tripwire for the class rather than the instance.
 */

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...routeFiles(path));
    else if (entry === "route.ts") out.push(path);
  }
  return out;
}

const files = routeFiles(new URL("../app/api", import.meta.url).pathname);

/** Strip comments so prose about the rule cannot satisfy the rule. */
const code = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("every route that parses a body rejects a non-object before touching it", () => {
  const unguarded: string[] = [];
  for (const file of files) {
    const src = code(readFileSync(file, "utf8"));
    if (!/export (const|async function) (POST|PATCH|PUT|DELETE)\b/.test(src)) continue;

    for (const match of src.matchAll(/\bawait\s+(?:req|request)\.json\(\)/g)) {
      const after = src.slice(match.index ?? 0, (match.index ?? 0) + 700);
      const guarded =
        // the shared reader does this itself
        /readJsonObject/.test(src) ||
        // an explicit object check
        /typeof\s+\w+\s*!==\s*"object"/.test(after) ||
        // a validator that owns the whole body
        /validate\w+\(\s*await/.test(src) ||
        // optional chaining on first use is equivalent for a null body
        /\bbody\?\./.test(after) ||
        // an explicit falsy check before any property access also covers null,
        // and an array then fails the property checks that follow it
        /if\s*\(\s*!body\s*\|\|/.test(after) ||
        // a validator handed the whole body, inside a try that answers 400
        /validate\w+\(\s*body\b/.test(after);
      if (!guarded) {
        unguarded.push(file.replace(/.*\/app\//, "app/"));
      }
    }
  }
  assert.deepEqual(
    [...new Set(unguarded)],
    [],
    `a null or array body would reach a property access in:\n  ${[...new Set(unguarded)].join("\n  ")}`,
  );
});

test("the tripwire would catch the shape it exists for", () => {
  // Guarding the guard: if the pattern stopped matching, the test above would
  // pass by examining nothing.
  const bad = `export async function POST(req: Request) {
    let body; try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
    const x = body.pickup;
  }`;
  const after = bad.slice(bad.indexOf("await req.json()"));
  assert.equal(/typeof\s+\w+\s*!==\s*"object"/.test(after), false);

  const good = `export async function POST(req: Request) {
    let body; try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Send a JSON object.", 400);
    const x = body.pickup;
  }`;
  const afterGood = good.slice(good.indexOf("await req.json()"));
  assert.equal(/typeof\s+\w+\s*!==\s*"object"/.test(afterGood), true);
});

test("the sweep is not vacuous", () => {
  const parsing = files.filter((f) => {
    const src = code(readFileSync(f, "utf8"));
    return /export (const|async function) (POST|PATCH|PUT|DELETE)\b/.test(src)
      && /\bawait\s+(?:req|request)\.json\(\)/.test(src);
  });
  assert.ok(parsing.length >= 20, `only ${parsing.length} body-parsing routes found; the pattern has drifted`);
});
