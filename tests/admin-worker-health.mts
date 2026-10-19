import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

Object.assign(process.env, { NODE_ENV: "test", PAYMENT_PROVIDER: "paystack" });
type Beat = { name: string; ranAt: Date; detail?: unknown };
const now = Date.parse("2026-10-19T09:00:00Z");
let beats: Beat[] = [];
let unreadable = false;
let projection: unknown;
Object.assign(globalThis, { prisma: {
  opsHeartbeat: { findMany: async (query: unknown) => { projection = query; if (unreadable) throw new Error("private database failure"); return beats; } },
  notificationDelivery: { count: async () => 0, findFirst: async () => null },
  pushDevice: { count: async () => 0 },
} });
const { systemHealth } = await import("../app/api/admin/_lib/system-health.js");
const { SystemHealthStrip, describeWorker, describePush } = await import("../components/admin/system-health-strip.js");
const beat = (name: string, minutes: number, detail: unknown = { errors: [], failed: 0 }) => ({ name, ranAt: new Date(now - minutes * 60_000), detail });
const reset = () => { unreadable = false; beats = []; };

test("empty queue cannot stand in for missing operations and push scheduler receipts", async () => {
  reset(); const h = await systemHealth(now);
  assert.equal(h.push!.pending, 0); assert.equal(h.push!.workerStalled, false);
  assert.equal(h.operations!.stalled, true); assert.equal(h.pushScheduler!.stalled, true);
  assert.equal(h.operations!.lastRanAt, null); assert.equal(h.operations!.errorCount, null);
  assert.match(describePush(h.push, h.pushScheduler).detail, /scheduler.*receipt/i);
  assert.equal(describePush(h.push, h.pushScheduler).tone, "bad");
});

test("unreadable receipts stay unknown, with no raw database error or worker details", async () => {
  reset(); unreadable = true; const h = await systemHealth(now);
  assert.equal(h.operations!.unreadable, true); assert.equal(h.pushScheduler!.unreadable, true);
  assert.equal(describeWorker(h.operations, "operations", now).tone, "warn");
  assert.doesNotMatch(JSON.stringify(h), /private database failure/);
});

test("both schedulers have a fifteen minute threshold and future dates are invalid", async () => {
  for (const [minutes, stalled] of [[15, false], [15.01, true], [-0.001, true], [60, true]] as const) {
    reset(); beats = [beat("operations", minutes), beat("push-recovery", minutes)];
    const h = await systemHealth(now);
    assert.equal(h.operations!.stalled, stalled, `operations age ${minutes}`);
    assert.equal(h.pushScheduler!.stalled, stalled, `push age ${minutes}`);
    if (minutes < 0) { assert.equal(h.operations!.invalidTimestamp, true); assert.equal(h.operations!.lastRanAt, null); }
  }
});

test("fresh receipts report step failures without leaking payloads or claiming device delivery", async () => {
  reset(); beats = [beat("operations", 2, { errors: ["private step", { secret: "never expose" }], paymentRecoveryDeferred: 3 }), beat("push-recovery", 1, { failed: 4, sent: 6, token: "never expose" })];
  const h = await systemHealth(now);
  assert.equal(h.operations!.errorCount, 2); assert.equal(h.operations!.paymentRecoveryDeferred, 3);
  assert.equal(h.pushScheduler!.errorCount, 4);
  assert.equal(describeWorker(h.operations, "operations", now).tone, "bad");
  assert.match(describeWorker(h.operations, "operations", now).detail, /3 jobs deferred to financial recovery/);
  assert.equal(describeWorker(h.pushScheduler, "push", now).tone, "bad");
  assert.doesNotMatch(JSON.stringify(h), /private step|never expose|token/);
  assert.deepEqual(projection, { where: { name: { in: ["recovery", "operations", "push-recovery", "webhook:paystack"] } }, select: { name: true, ranAt: true, detail: true } });
});

test("malformed counts stay unknown and a future recovery receipt is not green", async () => {
  reset(); beats = [beat("operations", 0, { errors: "not a list", paymentRecoveryDeferred: -2 }), beat("push-recovery", 0, { failed: 0.5 }), beat("recovery", -1)];
  const h = await systemHealth(now);
  assert.equal(h.operations!.errorCount, null); assert.equal(h.operations!.paymentRecoveryDeferred, null);
  assert.equal(h.pushScheduler!.errorCount, null); assert.equal(h.sweep.stalled, true); assert.equal(h.sweep.lastRanAt, null);
});

test("rendered strip separates nonfinancial operations, recovery and queue evidence", async () => {
  reset(); beats = [beat("operations", 1), beat("push-recovery", 45)];
  const h = await systemHealth(now);
  const html = renderToStaticMarkup(React.createElement(SystemHealthStrip, { health: h, checkedAt: new Date(now).toISOString() }));
  assert.match(html, /Operations worker/); assert.match(html, /Push scheduler/); assert.match(html, /stalled/);
  assert.match(html, /Financial recovery/); assert.match(html, /Queue empty/);
  assert.match(html, /does not prove.*device/i); assert.match(html, /does not run refunds or payouts/i);
});

test("legacy reports without receipt fields render unknown rather than green", async () => {
  reset(); const h = await systemHealth(now); delete h.operations; delete h.pushScheduler;
  const html = renderToStaticMarkup(React.createElement(SystemHealthStrip, { health: h, checkedAt: new Date(now).toISOString() }));
  assert.match(html, /Receipt unavailable/); assert.equal(describePush(h.push).tone, "warn");
});

test("actual renderer shows unreadable and invalid receipts, and fresh zero-failure facts stay distinct", async () => {
  reset(); unreadable = true;
  let h = await systemHealth(now);
  let html = renderToStaticMarkup(React.createElement(SystemHealthStrip, { health: h, checkedAt: new Date(now).toISOString() }));
  assert.match(html, /Receipt unavailable/); assert.match(html, /Worker health is unknown/);
  reset(); beats = [beat("operations", -1), { name: "push-recovery", ranAt: new Date(NaN) }];
  h = await systemHealth(now);
  html = renderToStaticMarkup(React.createElement(SystemHealthStrip, { health: h, checkedAt: new Date(now).toISOString() }));
  assert.match(html, /Invalid receipt time/); assert.equal(h.pushScheduler!.invalidTimestamp, true);
  reset(); beats = [beat("operations", 2), beat("push-recovery", 1)]; h = await systemHealth(now);
  assert.equal(describeWorker(h.operations, "operations", now).tone, "ok");
  assert.equal(describeWorker(h.pushScheduler, "push", now).tone, "ok");
  html = renderToStaticMarkup(React.createElement(SystemHealthStrip, { health: h, checkedAt: new Date(now).toISOString() }));
  assert.match(html, /Last ran 2 min ago/); assert.match(html, /does not prove provider acceptance or device delivery/);
});
