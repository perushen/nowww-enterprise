import assert from "node:assert/strict";
import test from "node:test";

/**
 * Whether the deployment says it is ready, and whether that answer is worth
 * anything.
 *
 * `enterprise.ready` was hardcoded false, so the pilot readiness gate that reads
 * it as a blocker was permanently red and therefore ignorable. And the gap list
 * had a hole with the shape of a launch failure: the conditions fired for a live
 * key and a test key and said nothing when there was no key at all, so a
 * deployment that could not take a single payment reported a clean bill of
 * health. Production was in exactly that state.
 *
 * Isolated: no database, no provider, no network.
 */
Object.assign(process.env, { NODE_ENV: "test" });
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

Object.assign(globalThis, {
  prisma: { $queryRaw: async () => [{ one: 1 }] },
});

const health = await import("../app/api/health/route");

type Health = {
  enterprise: {
    ready: boolean;
    readinessStatus: string;
    blocking: string[];
    advisory: string[];
    gaps: string[];
  };
};

async function read(env: Record<string, string | undefined>): Promise<Health["enterprise"]> {
  const was: Row = {};
  for (const [k, v] of Object.entries(env)) {
    was[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    const res = await health.GET();
    return ((await res.json()) as Health).enterprise;
  } finally {
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = String(v);
    }
  }
}

/** A deployment with nothing wrong with it. */
const CLEAN = {
  PAYMENT_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_live_pretend",
  PAYSTACK_LIVE_ENABLED: "true",
  PAYSTACK_WEBHOOK_CONFIGURED: "true",
  NOWWW_LIVE_TRANSPORT: "true",
  CRON_SECRET: "cron-secret",
  ENTERPRISE_DEMO: undefined,
  ADMIN_REQUIRE_AUTH: "true",
};

test("no payment credential at all is blocking, which it never used to be", async () => {
  // The state production was actually in: provider selected, no key, zero gaps
  // reported, and nothing buyable.
  const e = await read({ ...CLEAN, PAYSTACK_SECRET_KEY: undefined });
  assert.equal(e.ready, false);
  assert.ok(e.blocking.some((g) => /no paystack payment credential/i.test(g)), e.blocking.join(" | "));
  assert.match(e.readinessStatus, /BLOCKED/);
});

test("a clean deployment is ready, and says the release is still unverified", async () => {
  const e = await read(CLEAN);
  assert.deepEqual(e.blocking, [], e.blocking.join(" | "));
  assert.equal(e.ready, true);
  // Configuration being clean is not the same as the journeys having been walked,
  // which was the point the hardcoded false was making.
  assert.equal(e.readinessStatus, "CONFIG_CLEAN_UNVERIFIED");
});

test("a test key does not block a release, it is only worth saying", async () => {
  const e = await read({ ...CLEAN, PAYSTACK_SECRET_KEY: "sk_test_pretend", PAYSTACK_LIVE_ENABLED: undefined });
  assert.ok(e.advisory.some((g) => /test key/i.test(g)), e.advisory.join(" | "));
  assert.ok(!e.blocking.some((g) => /test key/i.test(g)), "a test key must not block");
  assert.equal(e.ready, true);
});

test("a live key without approved fares is blocking, because every quote would refuse", async () => {
  const e = await read({ ...CLEAN, NOWWW_LIVE_TRANSPORT: undefined });
  assert.ok(e.blocking.some((g) => /NOWWW_LIVE_TRANSPORT/.test(g)), e.blocking.join(" | "));
  assert.equal(e.ready, false);
});

test("a missing scheduled-worker secret is blocking", async () => {
  // Nothing recovers a lapsed offer, a stuck dispatch, a failed refund or an
  // unresolved transfer, and no queued push is ever sent.
  const e = await read({ ...CLEAN, CRON_SECRET: undefined });
  assert.ok(e.blocking.some((g) => /CRON_SECRET/.test(g)), e.blocking.join(" | "));
  assert.equal(e.ready, false);
});

test("a Paystack deployment is not asked for a Stripe webhook secret", async () => {
  // It used to be, which reported a gap nobody could close.
  const e = await read({ ...CLEAN, STRIPE_WEBHOOK_SECRET: undefined });
  assert.ok(!e.blocking.some((g) => /STRIPE_WEBHOOK_SECRET/.test(g)), e.blocking.join(" | "));
  assert.equal(e.ready, true);
});

test("but it is asked for its own webhook", async () => {
  const e = await read({ ...CLEAN, PAYSTACK_WEBHOOK_CONFIGURED: undefined });
  assert.ok(e.blocking.some((g) => /PAYSTACK_WEBHOOK_CONFIGURED/.test(g)), e.blocking.join(" | "));
  assert.equal(e.ready, false);
});

test("an open admin is blocking", async () => {
  const e = await read({ ...CLEAN, ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: undefined });
  assert.ok(e.blocking.some((g) => /ENTERPRISE_DEMO/.test(g)), e.blocking.join(" | "));
  assert.equal(e.ready, false);
});

test("gaps still carries everything, so nothing reading it loses information", async () => {
  const e = await read({ ...CLEAN, PAYSTACK_SECRET_KEY: "sk_test_pretend", PAYSTACK_LIVE_ENABLED: undefined, CRON_SECRET: undefined });
  assert.deepEqual(e.gaps, [...e.blocking, ...e.advisory]);
  assert.ok(e.gaps.length >= 2, e.gaps.join(" | "));
});

test("ready is never true while anything blocking remains", async () => {
  // The property the pilot gate depends on.
  for (const broken of [
    { PAYSTACK_SECRET_KEY: undefined },
    { CRON_SECRET: undefined },
    { NOWWW_LIVE_TRANSPORT: undefined },
    { PAYSTACK_WEBHOOK_CONFIGURED: undefined },
  ]) {
    const e = await read({ ...CLEAN, ...broken });
    assert.ok(e.blocking.length > 0, JSON.stringify(broken));
    assert.equal(e.ready, false, JSON.stringify(broken));
  }
});
