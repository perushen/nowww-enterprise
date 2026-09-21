import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * A tripwire, in the spirit of tests/deploy-schedule.mts.
 *
 * `enforce` is synchronous and `enforceShared` is not. A call site that drops
 * the `await` does not fail loudly: it assigns a Promise, a Promise is truthy,
 * and the handler returns it as though it were a 429. Every request to that
 * route would then be refused — with a body that is not a response at all.
 *
 * That is a one-character mistake with a total outage on the other side of it,
 * and it is invisible to the type checker at the call sites here, which assign
 * to an untyped const. So it is checked by reading the source.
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

test("every enforceShared call site awaits it", () => {
  const offenders: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const [index, line] of source.split("\n").entries()) {
      if (!line.includes("enforceShared(")) continue;
      if (line.includes("import")) continue;
      if (!/await\s+enforceShared\(/.test(line)) {
        offenders.push(`${file.replace(/.*\/app\//, "app/")}:${index + 1}  ${line.trim()}`);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `enforceShared called without await — these routes would refuse every request:\n  ${offenders.join("\n  ")}`,
  );
});

test("the tripwire would actually catch a missing await", () => {
  // Guarding the guard: if the pattern above stopped matching, the test would
  // pass by doing nothing. This checks it fails on the shape it exists for.
  const bad = 'const limited = enforceShared(req, "auth", null);';
  assert.equal(/await\s+enforceShared\(/.test(bad), false);
  const good = 'const limited = await enforceShared(req, "auth", null);';
  assert.equal(/await\s+enforceShared\(/.test(good), true);
});

test("at least one route uses the shared limiter, so the tripwire is not vacuous", () => {
  const adopted = files.filter((f) => /await\s+enforceShared\(/.test(readFileSync(f, "utf8")));
  assert.ok(adopted.length >= 4, `only ${adopted.length} routes use the shared limiter`);
});

/**
 * Every route that can move money has a ceiling.
 *
 * Found by adoption rather than by a list somebody maintains: a route that
 * reaches the ledger, the payout tables, the payment provider or the order
 * confirmation is a route where an unbounded caller costs real money -- a billed
 * provider call, a refund round trip, a booking written per request. Three of
 * them had no limit at all, and nothing said so.
 *
 * The set is derived from imports, so a new money route joins it by being
 * written rather than by being remembered.
 */
const MONEY = /@\/lib\/ledger|@\/lib\/payouts|@\/lib\/paystack|@\/lib\/stripe|confirmQuote|createPaystackCheckout|requestPaystackRefund|initiateTransfer/;
const WRITES = /export (?:const|async function) (?:POST|PATCH|PUT|DELETE)\b/;

/**
 * Routes the provider calls rather than a person, so a per-caller ceiling is
 * the wrong shape. A webhook is authenticated by an HMAC signature over the
 * exact body and is rejected without one, and rate-limiting the provider's
 * retries would drop settlements we have already been told about.
 */
const NOT_PER_CALLER = [/\/webhooks\//, /\/cron\//];

test("every route that can move money bounds its caller", () => {
  const unbounded: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    if (!MONEY.test(source) || !WRITES.test(source)) continue;
    const relative = file.replace(/.*\/app\//, "app/");
    if (NOT_PER_CALLER.some((skip) => skip.test(relative))) continue;
    if (!/(await\s+)?enforce(Shared)?\(/.test(source)) unbounded.push(relative);
  }
  assert.deepEqual(
    unbounded,
    [],
    `these routes reach money and have no rate limit:\n  ${unbounded.join("\n  ")}`,
  );
});

test("the money tripwire is not vacuous", () => {
  // If the import patterns stopped matching, the test above would pass by
  // examining nothing.
  const matched = files.filter((f) => {
    const source = readFileSync(f, "utf8");
    return MONEY.test(source) && WRITES.test(source);
  });
  assert.ok(matched.length >= 6, `only ${matched.length} money-writing routes found; the pattern has drifted`);
});
