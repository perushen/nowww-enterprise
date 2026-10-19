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

/**
 * The sweep's receipt. A recent one by default, so every other test here reads
 * a deployment whose worker is running -- which is the state they are about.
 */
let heartbeat: { name: string; ranAt: Date; detail: unknown } | null =
  { name: "recovery", ranAt: new Date(), detail: null };
/** Proof a signed provider webhook reached this deployment. */
let webhookReceipt: { name: string; ranAt: Date; detail: unknown } | null = null;
let boundaryReceipts: Map<string, { name: string; ranAt: Date; detail: unknown }> | null = null;

Object.assign(globalThis, {
  prisma: {
    $queryRaw: async () => [{ one: 1 }],
    opsHeartbeat: {
      findUnique: async ({ where }: { where: { name: string } }) =>
        boundaryReceipts ? boundaryReceipts.get(where.name) ?? null : where.name === "recovery" ? heartbeat : webhookReceipt,
      findMany: async () => boundaryReceipts ? [...boundaryReceipts.values()] : [heartbeat, webhookReceipt].filter(Boolean),
    },
  },
});

const health = await import("../app/api/health/route");
const { systemHealth } = await import("../app/api/admin/_lib/system-health");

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

/** The whole payload, for the parts that are not under `enterprise`. */
async function readFull(env: Record<string, string | undefined> = {}): Promise<Record<string, unknown>> {
  const was: Row = {};
  for (const [k, v] of Object.entries(env)) {
    was[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return (await (await health.GET()).json()) as Record<string, unknown>;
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
  // Fictional geometry only in this isolated no-network configuration test.
  NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON:JSON.stringify({type:"Polygon",coordinates:[[[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]]]}),
  NOWWW_TRANSPORT_SERVICE_AREA_APPROVED:"true",
  CRON_SECRET: "cron-secret",
  NOAH_QUOTE_SECRET: "a-quote-signing-secret-of-at-least-32-chars",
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

test("live health cannot certify transport with an unapproved or malformed boundary",async()=>{
 for(const override of [{NOWWW_TRANSPORT_SERVICE_AREA_APPROVED:"false"},{NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON:"not-json"},{NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON:undefined}]){
  const result=await read({...CLEAN,...override});assert.equal(result.ready,false);assert.ok(result.blocking.some(message=>message.includes("service-area Polygon")));
 }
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

/**
 * A worker that is not running fails in complete silence.
 *
 * Nothing is written, nothing errors, and every dashboard stays green.
 * Measured on 2026-09-21: the GitHub Actions schedule had produced 79
 * consecutive successful runs that each exited immediately on two unset
 * repository secrets, while /api/health reported `recoverySweepConfigured:
 * true` -- because that read CRON_SECRET in Vercel, which is a different
 * question from whether anything calls the endpoint.
 *
 * The sweep now leaves a receipt and health reads it, so the two are
 * distinguishable.
 */
test("a sweep that has never run is blocking, not quietly fine", async () => {
  heartbeat = null;
  try {
    const e = await read(CLEAN);
    assert.ok(e.blocking.some((g) => /recovery sweep has never run/i.test(g)), e.blocking.join(" | "));
    assert.equal(e.ready, false, "a deployment whose worker never ran is not ready");
  } finally {
    heartbeat = { name: "recovery", ranAt: new Date(), detail: null };
  }
});

test("a sweep that ran minutes ago raises nothing, and says when", async () => {
  heartbeat = { name: "recovery", ranAt: new Date(Date.now() - 4 * 60_000), detail: null };
  try {
    const e = await read(CLEAN);
    assert.equal(e.blocking.some((g) => /recovery sweep/i.test(g)), false, e.blocking.join(" | "));
    const body = await readFull(CLEAN);
    const pilot = body.pilot as { recoverySweep: { stalled: boolean; minutesAgo: number } };
    assert.equal(pilot.recoverySweep.stalled, false);
    assert.equal(pilot.recoverySweep.minutesAgo, 4);
  } finally {
    heartbeat = { name: "recovery", ranAt: new Date(), detail: null };
  }
});

test("a sweep that has stopped is caught, and says how long it has been", async () => {
  heartbeat = { name: "recovery", ranAt: new Date(Date.now() - 200 * 60_000), detail: null };
  try {
    const e = await read(CLEAN);
    assert.ok(e.blocking.some((g) => /last ran 200 minutes ago/i.test(g)), e.blocking.join(" | "));
    assert.equal(e.ready, false);
  } finally {
    heartbeat = { name: "recovery", ranAt: new Date(), detail: null };
  }
});

test("the daily backstop alone does not read as healthy", async () => {
  // Vercel's cron is 0 2 * * *. This repository's own workflow comment calls a
  // daily cadence useless for a 45-second offer TTL, so a 12-hour-old sweep
  // must not look fine just because something ran.
  heartbeat = { name: "recovery", ranAt: new Date(Date.now() - 12 * 60 * 60_000), detail: null };
  try {
    const e = await read(CLEAN);
    assert.ok(e.blocking.some((g) => /recovery sweep/i.test(g)), e.blocking.join(" | "));
  } finally {
    heartbeat = { name: "recovery", ranAt: new Date(), detail: null };
  }
});

test("without CRON_SECRET the missing-secret gap is raised, not the staleness one", async () => {
  // Two different faults. Reporting both for one cause would have an operator
  // chasing a worker that was never wired up in the first place.
  heartbeat = null;
  try {
    const e = await read({ ...CLEAN, CRON_SECRET: undefined });
    assert.ok(e.blocking.some((g) => /CRON_SECRET missing/i.test(g)), e.blocking.join(" | "));
    assert.equal(e.blocking.some((g) => /recovery sweep has never run/i.test(g)), false);
  } finally {
    heartbeat = { name: "recovery", ranAt: new Date(), detail: null };
  }
});

/**
 * The webhook question, answered by evidence instead of a promise.
 *
 * PAYSTACK_WEBHOOK_CONFIGURED asked somebody to assert that a webhook existed,
 * and nothing could check the assertion -- so an unset flag looked exactly
 * like a webhook nobody had configured, and a flag set too early silenced the
 * question for good. A signed event arriving proves it, and cannot be faked by
 * anyone who merely guessed the URL.
 */
test("a deployment no webhook has ever reached is blocking, flag or no flag", async () => {
  webhookReceipt = null;
  const e = await read({ ...CLEAN, PAYSTACK_WEBHOOK_CONFIGURED: undefined });
  assert.ok(e.blocking.some((g) => /no signed paystack webhook has ever reached/i.test(g)), e.blocking.join(" | "));
  assert.equal(e.ready, false);
});

test("one signed webhook clears it, with no flag set at all", async () => {
  webhookReceipt = { name: "webhook:paystack", ranAt: new Date(), detail: { lastEvent: "charge.success" } };
  try {
    const e = await read({ ...CLEAN, PAYSTACK_WEBHOOK_CONFIGURED: undefined });
    assert.equal(e.blocking.some((g) => /webhook/i.test(g)), false, e.blocking.join(" | "));
    const body = await readFull({ ...CLEAN, PAYSTACK_WEBHOOK_CONFIGURED: undefined });
    const ent = body.enterprise as { paystackWebhookProven: boolean; paystackWebhookLastAt: string | null };
    assert.equal(ent.paystackWebhookProven, true);
    assert.ok(ent.paystackWebhookLastAt, "the time it last arrived is reported");
  } finally {
    webhookReceipt = null;
  }
});

test("the flag still overrides, because a deployment can be right before its first event", async () => {
  webhookReceipt = null;
  const e = await read(CLEAN);
  assert.equal(e.blocking.some((g) => /webhook/i.test(g)), false, e.blocking.join(" | "));
  const evidence = e as unknown as { paystackWebhookProven: boolean; paystackWebhookLastAt: string | null; paystackWebhookConfigurationOverride: boolean };
  assert.equal(evidence.paystackWebhookProven, false, "configuration is not a signed receipt");
  assert.equal(evidence.paystackWebhookLastAt, null);
  assert.equal(evidence.paystackWebhookConfigurationOverride, true);
});

test("an override cannot hide a real signed webhook's timestamp", async () => {
  webhookReceipt = { name: "webhook:paystack", ranAt: new Date(), detail: { lastEvent: "charge.success" } };
  try {
    const body = await readFull(CLEAN);
    const evidence = body.enterprise as { paystackWebhookProven: boolean; paystackWebhookLastAt: string | null };
    assert.equal(evidence.paystackWebhookProven, true);
    assert.equal(evidence.paystackWebhookLastAt, webhookReceipt.ranAt.toISOString());
  } finally { webhookReceipt = null; }
});

/**
 * `paymentWebhookConfigured` is what scripts/pilot-ready.ts gates on, at blocker
 * severity. It read the flag alone while the blocking list above read the
 * evidence, so a deployment a signed webhook had actually reached was `ready`
 * here and blocked there. Two answers to one question is how an operator learns
 * to ignore both.
 */
test("the webhook field pilot-ready reads agrees with the blocking list", async () => {
  type Ent = { paymentWebhookConfigured: boolean; blocking: string[] };
  const webhookBlocked = (e: Ent) => e.blocking.some((g) => /webhook/i.test(g));

  webhookReceipt = { name: "webhook:paystack", ranAt: new Date(), detail: { lastEvent: "charge.success" } };
  try {
    const e = (await read({ ...CLEAN, PAYSTACK_WEBHOOK_CONFIGURED: undefined })) as unknown as Ent;
    assert.equal(webhookBlocked(e), false);
    assert.equal(e.paymentWebhookConfigured, true, "a webhook that has arrived is configured");
  } finally {
    webhookReceipt = null;
  }

  const never = (await read({ ...CLEAN, PAYSTACK_WEBHOOK_CONFIGURED: undefined })) as unknown as Ent;
  assert.equal(webhookBlocked(never), true);
  assert.equal(never.paymentWebhookConfigured, false, "a webhook that never arrived is not configured");

  // No credential, no webhook worth the name: the flag alone does not configure payments.
  const keyless = (await read({ ...CLEAN, PAYSTACK_SECRET_KEY: undefined })) as unknown as Ent;
  assert.equal(keyless.paymentWebhookConfigured, false);
});

/**
 * Seen in production: CRON_SECRET set, a sweep that had never run, and no
 * blocker saying so -- because reading the heartbeat threw, and the catch
 * reported the sweep as not stalled. The likeliest cause is the OpsHeartbeat
 * migration not having been applied, and the same table holds the webhook and
 * sign-in receipts, so every proof built on it was silently impossible.
 */
test("a heartbeat table that cannot be read is a blocker, not a healthy sweep", async () => {
  const db = (globalThis as unknown as { prisma: { opsHeartbeat: { findUnique: unknown } } }).prisma;
  const original = db.opsHeartbeat.findUnique;
  db.opsHeartbeat.findUnique = async () => {
    throw new Error('relation "OpsHeartbeat" does not exist');
  };
  try {
    const e = await read(CLEAN);
    assert.equal(e.ready, false, "an unreadable heartbeat must not read as ready");
    assert.ok(e.blocking.some((g) => /OpsHeartbeat/.test(g) && /migrations/.test(g)), e.blocking.join(" | "));
    const body = await readFull(CLEAN);
    const sweep = (body.pilot as { recoverySweep: { stalled: boolean; unreadable?: boolean } }).recoverySweep;
    assert.equal(sweep.unreadable, true);
  } finally {
    db.opsHeartbeat.findUnique = original;
  }
});

test("a missing quote-signing secret is blocking: no basket can be priced without it", async () => {
  for (const secret of [undefined, "too-short"]) {
    const e = await read({ ...CLEAN, NOAH_QUOTE_SECRET: secret });
    assert.ok(e.blocking.some((g) => /NOAH_QUOTE_SECRET/.test(g)), e.blocking.join(" | "));
  }
  const ok = await read(CLEAN);
  assert.equal(ok.blocking.some((g) => /NOAH_QUOTE_SECRET/.test(g)), false);
});

for (const [worker, cutoffMinutes] of [["operations", 15], ["push-recovery", 15], ["recovery", 120]] as const) {
  test(`${worker}: public route and admin agree on missing, future, invalid, exact cutoff and one millisecond stale receipts`, async (t) => {
    const now = Date.parse("2026-10-19T12:00:00Z");
    t.mock.method(Date, "now", () => now);
    const oldProvider = process.env.PAYMENT_PROVIDER;
    process.env.PAYMENT_PROVIDER = "paystack";
    try {
      for (const [label, timestamp, stalled] of [
        ["missing", null, true], ["future", now + 1, true], ["invalid", NaN, true],
        ["exact cutoff", now - cutoffMinutes * 60_000, false],
        ["one millisecond stale", now - cutoffMinutes * 60_000 - 1, true],
      ] as const) {
        boundaryReceipts = new Map(["operations", "push-recovery", "recovery"].map(name => [name, { name, ranAt: new Date(now), detail: { errors: [], failed: 0, paymentRecoveryDeferred: 0 } }]));
        if (timestamp === null) boundaryReceipts.delete(worker);
        else boundaryReceipts.get(worker)!.ranAt = new Date(timestamp);
        const body = await readFull(CLEAN);
        const pilot = body.pilot as { operationsSweep: { stalled: boolean; lastRanAt: string | null }; recoverySweep: { stalled: boolean; lastRanAt: string | null } };
        const push = body.push as { schedulerStalled: boolean; workerLastRanAt: string | null };
        const admin = await systemHealth(now);
        const actualPublic = worker === "operations" ? pilot.operationsSweep.stalled : worker === "push-recovery" ? push.schedulerStalled : pilot.recoverySweep.stalled;
        const actualAdmin = worker === "operations" ? admin.operations!.stalled : worker === "push-recovery" ? admin.pushScheduler!.stalled : admin.sweep.stalled;
        assert.equal(actualPublic, stalled, `public ${worker}: ${label}`);
        assert.equal(actualAdmin, stalled, `admin ${worker}: ${label}`);
        assert.equal(actualPublic, actualAdmin, `${worker}: ${label}`);
        if (label === "future" || label === "invalid") {
          const publicTime = worker === "operations" ? pilot.operationsSweep.lastRanAt : worker === "push-recovery" ? push.workerLastRanAt : pilot.recoverySweep.lastRanAt;
          assert.equal(publicTime, null, "Untrusted timestamps are not published as a valid receipt");
        }
      }
    } finally {
      boundaryReceipts = null;
      if (oldProvider === undefined) delete process.env.PAYMENT_PROVIDER;
      else process.env.PAYMENT_PROVIDER = oldProvider;
    }
  });
}
