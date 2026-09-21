import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * What a caller is allowed to be told when something throws.
 *
 * Forty-five sites across about thirty-five routes pass an exception straight to
 * the caller through getErrorMessage. Its `fallback` argument reads like a
 * safety net and is not one: it only ever applied to a thrown non-Error, so any
 * real Error went through verbatim. Prisma names the datasource in its errors,
 * so a connection blip told a signed-in caller our database host. Measured on
 * two routes before this existed.
 *
 * The fix cannot be "return the fallback always", because most of those routes
 * rely on domain messages reaching the person: "Finish your active job before
 * updating onboarding" is the answer, not noise. So the two kinds of string are
 * told apart by shape, and this checks both directions against the real corpus
 * rather than invented examples.
 */
const { getErrorMessage } = await import("../lib/api.js");
const { ValidationError } = await import("../lib/validate.js");
const FALLBACK = "__fallback__";
const shown = (err: unknown) => getErrorMessage(err, FALLBACK);

/** Every message lib/ throws for a person, read from the source at test time. */
function domainMessages(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.ts$/.test(entry)) files.push(path);
    }
  };
  walk(new URL("../lib", import.meta.url).pathname);

  const found = new Set<string>();
  for (const file of files) {
    for (const match of readFileSync(file, "utf8").matchAll(/throw (?:new )?(?:Error|CommerceError|ValidationError)\("([^"]+)"\)/g)) {
      found.add(match[1]);
    }
  }
  return [...found];
}

test("every message the domain writes for a person still reaches them", () => {
  // The regression that would matter most: closing the leak by silencing the app.
  const messages = domainMessages();
  assert.ok(messages.length > 50, `only found ${messages.length} domain messages; the scan has broken`);

  const swallowed = messages.filter((m) => shown(new Error(m)) !== m);
  assert.deepEqual(swallowed, [], `these are written for a person and were withheld:\n  ${swallowed.join("\n  ")}`);
});

test("and none of them looks like machinery in the first place", () => {
  // If a domain message ever does, the heuristic will start withholding it and
  // the test above will say so. This says why, one step earlier.
  const suspicious = domainMessages().filter((m) => m.length > 200 || /[\n\r]/.test(m));
  assert.deepEqual(suspicious, [], "a domain message is now long or multi-line; reword it or mark it");
});

test("a Prisma failure never names the database to the caller", () => {
  const real = "\nInvalid `prisma.product.findMany()` invocation:\n\nCan't reach database server at `ep-cool-water-123456-pooler.eu-central-1.aws.neon.tech:5432`";
  assert.equal(shown(new Error(real)), FALLBACK);
  assert.equal(shown(Object.assign(new Error(real), { code: "P1001" })), FALLBACK);
});

test("nor a host, a port, a driver code, a file or a stack frame", () => {
  for (const message of [
    "Can't reach database server at `db.abcdefgh.supabase.co:5432`",
    "connect ECONNREFUSED 127.0.0.1:5432",
    "getaddrinfo ENOTFOUND ep-round-dust.aws.neon.tech",
    "read ECONNRESET",
    "queryRaw failed with P2002",
    "TypeError: x is not a function\n    at foo (/app/lib/transport.ts:44:12)",
    "Error in /app/node_modules/@prisma/client/index.js:12",
    "Timed out fetching a new connection from the connection pool",
  ]) {
    assert.equal(shown(new Error(message)), FALLBACK, `leaked: ${JSON.stringify(message)}`);
  }
});

test("nor a TypeError from reaching into a body that was not there", () => {
  // The shape a null body produced on several routes before validation.
  for (const message of [
    "Cannot read properties of null (reading 'pickup')",
    "Cannot read properties of undefined (reading 'bookingId')",
    "undefined is not an object",
    "Unexpected token n in JSON at position 0",
  ]) {
    assert.equal(shown(new Error(message)), FALLBACK, `leaked: ${message}`);
  }
});

test("anything unreasonably long is withheld whatever it says", () => {
  assert.equal(shown(new Error("A perfectly polite sentence. ".repeat(20))), FALLBACK);
  // And the boundary is where it is claimed to be.
  assert.equal(shown(new Error("x".repeat(200))), "x".repeat(200));
  assert.equal(shown(new Error("x".repeat(201))), FALLBACK);
});

test("a ValidationError is always shown, since that is what it is for", () => {
  const err = new ValidationError("Choose a pickup from the address suggestions.");
  assert.equal(shown(err), "Choose a pickup from the address suggestions.");
});

test("a thrown string is judged by the same rule, not trusted for being a string", () => {
  assert.equal(shown("Payment has not settled."), "Payment has not settled.");
  assert.equal(shown("connect ECONNREFUSED 127.0.0.1:5432"), FALLBACK);
});

test("a throw that is neither an Error nor a string gets the fallback", () => {
  for (const thrown of [null, undefined, 42, { message: "secret host db.x.supabase.co" }, ["a"]]) {
    assert.equal(shown(thrown), FALLBACK, `leaked for ${JSON.stringify(thrown)}`);
  }
});

test("an empty or blank message does not become a blank reply", () => {
  assert.equal(shown(new Error("")), FALLBACK);
  assert.equal(shown(new Error("   ")), FALLBACK);
});

/**
 * A tripwire, in the spirit of tests/rate-limit-adoption.mts.
 *
 * getErrorMessage is the one place that decides what a caller may be told, and a
 * route can bypass it in one line by writing `e instanceof Error ? e.message :
 * "..."` itself. Eight routes did, which is how four of them kept leaking after
 * the helper was fixed. Nothing about that is visible to the type checker, so it
 * is checked by reading the source.
 *
 * Logging the reason is the point, so a `console.*` or `logEvent` line is fine.
 * Putting it in a response is not.
 */
test("no route builds a reply out of a raw exception message", () => {
  const routes: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry === "route.ts") routes.push(path);
    }
  };
  walk(new URL("../app/api", import.meta.url).pathname);
  assert.ok(routes.length > 40, `only found ${routes.length} routes; the scan has broken`);

  const offenders: string[] = [];
  for (const file of routes) {
    for (const [index, line] of readFileSync(file, "utf8").split("\n").entries()) {
      if (!/instanceof Error/.test(line) || !/\.message/.test(line)) continue;
      // A logged reason is wanted, not a leak.
      if (/console\.(error|warn|info|log)|logEvent\(/.test(line)) continue;
      offenders.push(`${file.replace(/.*\/app\//, "app/")}:${index + 1}  ${line.trim()}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `these bypass getErrorMessage and can hand a caller a Prisma error:\n  ${offenders.join("\n  ")}`,
  );
});

test("the tripwire would actually catch the shape it exists for", () => {
  // Guarding the guard: if the pattern stopped matching, this would pass by
  // doing nothing.
  const leak = 'return jsonError(e instanceof Error ? e.message : "Failed", 409);';
  const logged = 'console.error("[x]", err instanceof Error ? err.message : "failed");';
  const matches = (line: string) =>
    /instanceof Error/.test(line) && /\.message/.test(line) && !/console\.(error|warn|info|log)|logEvent\(/.test(line);
  assert.equal(matches(leak), true);
  assert.equal(matches(logged), false);
});
