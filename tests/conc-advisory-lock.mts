import assert from "node:assert/strict";
import test from "node:test";

/**
 * lib/advisory-lock.ts on its own, without a database.
 *
 * Two failures were measured against a real Postgres before this shape was
 * settled, and each test below pins one of them down:
 *
 * - With the blocking `pg_advisory_xact_lock`, waiters sat on pool connections
 *   until the holder could not get one for its own reads; every transaction
 *   timed out and the callbacks then ran unlocked. So: a waiter must poll with
 *   the TRY form and give its transaction back between attempts.
 * - With ten different parties at once, ten holders took the whole pool. So: a
 *   process runs only a couple of holders at a time, and a slot is not handed on
 *   until the holder's work has really finished, even if its transaction died.
 */
Object.assign(process.env, { NODE_ENV: "test" });

type Fake = {
  /** Keys held by an open transaction. */
  held: Set<string>;
  /** Transactions open right now, and the most ever open at once. */
  open: number;
  peak: number;
  attempts: number;
  /** Makes $transaction reject (as a timeout does) while the callback keeps running. */
  abandonAfterMs: number | null;
};
const fake: Fake = { held: new Set(), open: 0, peak: 0, attempts: 0, abandonAfterMs: null };

async function $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  const mine: string[] = [];
  fake.open++;
  fake.peak = Math.max(fake.peak, fake.open);
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      assert.match(strings.join("?"), /pg_try_advisory_xact_lock\(hashtext\(\?::text\)\)/);
      fake.attempts++;
      const key = String(values[0]);
      if (fake.held.has(key)) return [{ locked: false }];
      fake.held.add(key);
      mine.push(key);
      return [{ locked: true }];
    },
  };
  const end = () => {
    fake.open--;
    for (const key of mine) fake.held.delete(key);
    mine.length = 0;
  };
  const work = fn(tx);
  if (fake.abandonAfterMs === null) {
    try { return await work; } finally { end(); }
  }
  // Prisma's interactive-transaction timeout: the transaction is rolled back
  // (lock released) and the caller gets an error, but the JS callback is not
  // cancelled and carries on.
  const ms = fake.abandonAfterMs;
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { end(); reject(new Error("Transaction API error: expired transaction")); }, ms);
    work.then((value) => { clearTimeout(timer); end(); resolve(value); }, (err) => { clearTimeout(timer); end(); reject(err); });
  });
}

Object.assign(globalThis, { prisma: { $transaction } });
const { withAdvisoryLock, AdvisoryLockBusy } = await import("../lib/advisory-lock");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function resetFake() {
  fake.held.clear();
  fake.open = 0;
  fake.peak = 0;
  fake.attempts = 0;
  fake.abandonAfterMs = null;
}

test("callers on one key run one at a time, in full", { timeout: 5_000 }, async () => {
  resetFake();
  let inside = 0;
  let most = 0;
  const order: string[] = [];
  await Promise.all(["a", "b", "c"].map((name) =>
    withAdvisoryLock("payout:vendor:v1", async () => {
      inside++;
      most = Math.max(most, inside);
      order.push(`${name} in`);
      await sleep(15);
      order.push(`${name} out`);
      inside--;
    })));
  assert.equal(most, 1, `never two inside at once: ${order.join(", ")}`);
});

test("a waiter does not keep a transaction open while it waits", { timeout: 5_000 }, async () => {
  resetFake();
  let release: () => void = () => {};
  const blocker = withAdvisoryLock("k", () => new Promise<void>((resolve) => { release = resolve; }));
  await sleep(5);
  const waiter = withAdvisoryLock("k", async () => "got it");
  await sleep(80);
  assert.equal(fake.open, 1, "only the holder has a transaction open between attempts");
  assert.ok(fake.attempts > 2, "the waiter polled");
  release();
  assert.equal(await waiter, "got it");
  await blocker;
});

test("a lock that never frees up is reported, not waited on forever", { timeout: 5_000 }, async () => {
  resetFake();
  let release: () => void = () => {};
  const blocker = withAdvisoryLock("k", () => new Promise<void>((resolve) => { release = resolve; }));
  await sleep(5);
  let ran = false;
  await assert.rejects(
    withAdvisoryLock("k", async () => { ran = true; }, { waitMs: 60 }),
    (err: unknown) => err instanceof AdvisoryLockBusy,
  );
  assert.equal(ran, false);
  release();
  await blocker;
});

test("a process runs at most two holders at once, whatever the keys", { timeout: 5_000 }, async () => {
  resetFake();
  let inside = 0;
  let most = 0;
  await Promise.all(Array.from({ length: 8 }, (_, i) =>
    withAdvisoryLock(`payout:vendor:v${i}`, async () => {
      inside++;
      most = Math.max(most, inside);
      await sleep(10);
      inside--;
    })));
  assert.equal(most, 2);
  assert.ok(fake.peak <= 2, `transactions open at once: ${fake.peak}`);
});

test("a holder whose transaction expired still blocks this process until its work ends", { timeout: 5_000 }, async () => {
  resetFake();
  fake.abandonAfterMs = 20;
  const events: string[] = [];
  const slow = withAdvisoryLock("k", async () => {
    await sleep(60);
    events.push("slow work finished");
  }).catch(() => events.push("slow caller saw the timeout"));
  await sleep(5);
  fake.abandonAfterMs = null;
  // Two more, so one of them would need the slot the slow holder still occupies.
  const next = Promise.all([
    withAdvisoryLock("other-1", async () => { await sleep(80); events.push("other-1 ran"); }),
    withAdvisoryLock("k", async () => { events.push("next on k ran"); }),
  ]);
  await Promise.all([slow, next]);
  assert.ok(
    events.indexOf("slow work finished") < events.indexOf("next on k ran"),
    `nothing else on the key started before the orphaned work ended: ${events.join(", ")}`,
  );
});
