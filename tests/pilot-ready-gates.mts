import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * The go/no-go tool's gates, checked against what the endpoint they read can
 * actually say.
 *
 * `scripts/pilot-ready.ts` reads `/api/health` and turns fields into gates. A
 * gate is only worth the answers it can give, and two ways of getting that
 * wrong are invisible from the script alone:
 *
 * - READING A FIELD HEALTH NEVER PUBLISHES. `health.no_ozow` required
 *   `ent.ozowConfigured === undefined`. Health has never published that field,
 *   so the gate passed by absence and would have kept passing with every Ozow
 *   route restored. A renamed field fails the same way, in whichever direction
 *   `undefined` happens to fall.
 *
 * - COMPARING TO A VALUE HEALTH NEVER EMITS. `health.verified` required
 *   `readinessStatus === "VERIFIED"`. Health's only states are BLOCKED and
 *   CONFIG_CLEAN_UNVERIFIED, so the gate was red on every deployment that will
 *   ever exist — which teaches an operator to scroll past red.
 *
 * Both were found by reading, and this is what would have found them without
 * anyone having to. It is a source scan rather than a live call, so it errs
 * towards passing: a field published under some other object with the same
 * key would satisfy it. That is the honest limit of a cheap tripwire, and it
 * is still enough for the faults it exists to catch, which were names that
 * appeared nowhere at all.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url).pathname, "utf8");

const script = read("../scripts/pilot-ready.ts");
const health = read("../app/api/health/route.ts");
const receipt = read("../lib/notification-receipt.ts");
const env = read("../lib/env.ts");

/** The body of `const enterprise = { ... }` in the health route. */
function enterpriseObject(): string {
  const start = health.indexOf("const enterprise = {");
  assert.ok(start !== -1, "health no longer builds an enterprise object — update or delete this test");
  let depth = 0;
  for (let i = health.indexOf("{", start); i < health.length; i++) {
    if (health[i] === "{") depth++;
    else if (health[i] === "}" && --depth === 0) return health.slice(start, i);
  }
  throw new Error("unbalanced enterprise object");
}

/** The body of `integrationFlags()` in lib/env.ts. */
function integrationFlags(): string {
  const start = env.indexOf("export function integrationFlags");
  assert.ok(start !== -1, "integrationFlags() is gone — update or delete this test");
  return env.slice(start, env.indexOf("\n}", start));
}

/**
 * Field reads in the script, as `[object, field]`.
 *
 * The lookbehind skips gate ids such as "health.no_ozow", which are strings
 * that happen to share the prefix rather than reads of anything.
 */
function readsOf(object: string): string[] {
  const pattern = new RegExp(`(?<![\\w."'\`-])${object}\\.([a-zA-Z_]+)`, "g");
  return [...new Set([...script.matchAll(pattern)].map((m) => m[1]))].sort();
}

/** `field:` or shorthand `field,` as a key in an object literal or type. */
const declares = (source: string, field: string) =>
  new RegExp(`(^|[\\s{,])${field}\\s*[:,?]`, "m").test(source);

test("every enterprise field a gate reads is one health publishes", () => {
  const published = enterpriseObject();
  const reads = readsOf("ent");
  assert.ok(reads.length > 0, "pilot-ready reads no enterprise fields — update or delete this test");

  const phantom = reads.filter((field) => !declares(published, field));
  assert.deepEqual(
    phantom,
    [],
    `pilot-ready gates on enterprise.${phantom.join(", enterprise.")}, which /api/health does not publish. ` +
      "A gate on a missing field passes or fails by absence, whatever the deployment is doing.",
  );
});

test("every notification field a gate reads is one the evidence reports", () => {
  const phantom = readsOf("live").filter((field) => !declares(receipt, field));
  assert.deepEqual(
    phantom,
    [],
    `pilot-ready reads liveNotifications.${phantom.join(", liveNotifications.")}, ` +
      "which lib/notification-receipt.ts does not report.",
  );
});

test("every integration flag a gate reads is one health publishes", () => {
  const flags = integrationFlags();
  const phantom = readsOf("flags").filter((field) => !declares(flags, field));
  assert.deepEqual(phantom, [], `pilot-ready reads integrations.${phantom.join(", integrations.")}, which does not exist.`);
});

test("every value a gate compares a health field to is one health can emit", () => {
  const comparisons = [...script.matchAll(/\bent\.([a-zA-Z]+)\s*[!=]==\s*"([^"]+)"/g)];

  const unreachable = comparisons
    .filter(([, , value]) => !health.includes(`"${value}"`))
    .map(([, field, value]) => `${field} === "${value}"`);

  assert.deepEqual(
    unreachable,
    [],
    `pilot-ready compares ${unreachable.join(", ")}, a value /api/health never emits. ` +
      "A gate that cannot pass is red forever, and red forever is learned and ignored.",
  );
});

test("fixture runner never advertises a launch verdict or wider recruitment plan", () => {
  assert.doesNotMatch(script, /SOFT PILOT: READY|OPEN COMMUNITY: READY|Closed cohort OK|Invite 5–15 merchants/);
  assert.match(script, /FIXTURE REHEARSAL/);
  assert.match(script, /process\.exit\(verdict\.exitCode\)/);
});

test("fixture runner reports missing database as a skipped gate instead of hiding it", () => {
  assert.match(script, /gate\(\s*"db\.integrity",\s*"skipped"/);
});

test("technical document never directs fixture writes to a production origin", () => {
  const doc = read("../docs/PLATFORM_TECHNICAL_DOCUMENT.md");
  assert.doesNotMatch(doc, /SMOKE_BASE_URL=https:\/\/nowww[^\s]*\s+npm run pilot:ready/);
  assert.match(doc, /Historical snapshot/);
});
