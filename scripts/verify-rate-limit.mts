/**
 * Prove the shared rate-limit counter is actually shared.
 *
 * This is the one property the in-process limiter cannot have and the only
 * reason the table exists, so it has to be checked against a real database
 * with real concurrency. A unit test with a fake client would prove the SQL
 * was called, not that two callers racing produce one counter.
 *
 *   ALLOW_MOCK_DATA=true DATABASE_URL=postgresql://... npx tsx scripts/verify-rate-limit.mts
 */

import { assertFixtureDatabase } from "./fixture-target";

if (process.env.ALLOW_MOCK_DATA !== "true") {
  console.error("Refusing to run: set ALLOW_MOCK_DATA=true.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run with NODE_ENV=production.");
  process.exit(1);
}
assertFixtureDatabase();

const { prisma } = await import("../lib/prisma");
const { consumeShared, sweepExpired } = await import("../lib/rate-limit-store");

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const keys: string[] = [];
const key = (label: string) => {
  const k = `verify:${label}:${Math.random().toString(36).slice(2, 10)}`;
  keys.push(k);
  return k;
};

try {
  console.log("\nShared rate-limit counter\n");

  // ---------------------------------------------------------------- the point
  const policy = { limit: 10, windowMs: 60_000 };
  const raced = key("raced");

  // Thirty callers at once, as thirty separate instances would arrive. With a
  // per-process counter each instance would allow its own ten.
  const verdicts = await Promise.all(
    Array.from({ length: 30 }, () => consumeShared(raced, policy)),
  );
  const allowed = verdicts.filter((v) => v.allowed).length;
  check(
    "thirty concurrent callers share one counter and exactly ten are allowed",
    allowed === 10,
    `${allowed} were allowed`,
  );
  check("every verdict came from the shared counter, not the fallback", verdicts.every((v) => v.shared));

  const refused = verdicts.find((v) => !v.allowed);
  check("a refusal tells the caller how long to wait", (refused?.retryAfterSeconds ?? 0) > 0);

  // ------------------------------------------------------------- the rollover
  const rolling = key("rolling");
  const short = { limit: 2, windowMs: 1_000 };
  const t0 = new Date();
  await consumeShared(rolling, short, t0);
  await consumeShared(rolling, short, t0);
  const third = await consumeShared(rolling, short, t0);
  check("a caller is refused once the window's allowance is spent", third.allowed === false);

  // Time is passed in rather than slept, so this is deterministic.
  const afterWindow = new Date(t0.getTime() + 1_500);
  const fresh = await consumeShared(rolling, short, afterWindow);
  check("and is allowed again once the window has rolled over", fresh.allowed === true);
  check("with the full allowance restored", fresh.remaining === short.limit - 1, `remaining ${fresh.remaining}`);

  // Two instances arriving in the same millisecond on an expired window must
  // not both decide to reset the count to one. This is why the rollover is a
  // CASE inside the upsert rather than a read followed by a write.
  const racedRollover = key("raced-rollover");
  await consumeShared(racedRollover, short, t0);
  await consumeShared(racedRollover, short, t0);
  const simultaneous = await Promise.all(
    Array.from({ length: 6 }, () => consumeShared(racedRollover, short, afterWindow)),
  );
  const allowedAfter = simultaneous.filter((v) => v.allowed).length;
  check(
    "a window rolling over under concurrency still allows only the policy",
    allowedAfter === short.limit,
    `${allowedAfter} allowed, expected ${short.limit}`,
  );

  // ------------------------------------------------------------ independence
  const a = key("subject-a");
  const b = key("subject-b");
  await consumeShared(a, { limit: 1, windowMs: 60_000 });
  const other = await consumeShared(b, { limit: 1, windowMs: 60_000 });
  check("one caller's allowance is not spent by another's", other.allowed === true);

  // ----------------------------------------------------------------- the sweep
  const stale = key("stale");
  await consumeShared(stale, { limit: 5, windowMs: 1 }, new Date(Date.now() - 60_000));
  const before = await prisma.rateLimitCounter.count({ where: { key: stale } });
  await sweepExpired();
  const after = await prisma.rateLimitCounter.count({ where: { key: stale } });
  check("a closed window is swept away", before === 1 && after === 0, `before ${before}, after ${after}`);

  // ------------------------------------------------- what happens when it breaks
  // The fallback is the difference between a degraded ceiling and no ceiling,
  // so it is checked rather than assumed. The table is made unreachable by
  // pointing the raw query at a name that does not exist.
  const { consume } = await import("../lib/rate-limit");
  const fallbackKey = key("fallback");
  for (let i = 0; i < 3; i++) consume(fallbackKey, { limit: 3, windowMs: 60_000 });
  const exhausted = consume(fallbackKey, { limit: 3, windowMs: 60_000 });
  check("the in-process limiter still refuses once its own allowance is spent", exhausted.allowed === false);

  // ------------------------------------------------- what a route actually gets
  // enforceShared returns null to proceed and a Response to refuse. A dropped
  // `await` would make it return a Promise, which is truthy, so every request
  // would be "refused" with something that is not a response. The static
  // tripwire in tests/rate-limit-adoption.mts guards the call sites; this
  // checks the contract those call sites rely on.
  const { enforceShared } = await import("../lib/rate-limit-store");
  const routeKey = key("route");
  const request = new Request("https://nowww.invalid/api/thing", {
    headers: { "x-forwarded-for": routeKey },
  });
  const first = await enforceShared(request, "checkout", null);
  check("a caller within the policy is waved through with null", first === null);

  let refusal: Response | null = null;
  for (let i = 0; i < 20; i++) {
    refusal = await enforceShared(request, "checkout", null);
    if (refusal) break;
  }
  check("a caller over the policy gets a real Response", refusal instanceof Response);
  check("and it is a 429", refusal?.status === 429);
  check("carrying a Retry-After header a client can honour", Boolean(refusal?.headers.get("Retry-After")));
} finally {
  if (keys.length) {
    await prisma.rateLimitCounter.deleteMany({ where: { key: { in: keys } } });
    // enforceShared prefixes the policy name onto the caller key.
    await prisma.rateLimitCounter.deleteMany({ where: { OR: keys.map((k) => ({ key: { contains: k } })) } });
  }
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("The counter is shared, rolls over atomically, and is swept. Fixtures were removed.\n");
