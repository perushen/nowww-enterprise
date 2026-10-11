import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePilotHealth } from "../lib/pilot-preflight";

const now = Date.parse("2026-10-09T05:00:00Z");
const at = new Date(now - 4 * 60_000).toISOString();
const clean = () => ({ db: "up", enterprise: {
  ready: true, blocking: [], adminLocked: true, emailSignInProven: true, emailSignInLastAt: at,
  paymentsConfigured: true, paymentProvider: "paystack", paymentMode: "live",
  paystackWebhookMode: "live", paystackWebhookProven: true, paystackWebhookLastAt: at,
}, pilot: { recoverySweepConfigured: true, recoverySweep: { stalled: false, lastRanAt: at, minutesAgo: 4 } },
push: { workerStalled: false, abandoned: 0, schedulerStalled: false, workerLastRanAt: at },
whatsapp: { configured: true, inboundConfigured: true, webhookLastAt: at, queue: {
  workerStalled: false, workerLastRanAt: at, pending: 0, failed: 0, reviewRequired: 0,
} } });
const options = { whatsapp: true, livePayments: true };
test("passing automated evidence still requires customer UAT", () => {
  const result = evaluatePilotHealth(clean(), options, now);
  assert.equal(result.ok, true); assert.equal(result.status, "CHECKS_PASSED_UAT_REQUIRED");
});
test("a webhook flag cannot satisfy signed-delivery evidence", () => {
  const value = clean(); value.enterprise.paystackWebhookProven = false;
  const result = evaluatePilotHealth(value, options, now);
  assert.equal(result.ok, false); assert.equal(result.checks.find((c) => c.id === "payment_webhook")?.ok, false);
});
test("the former generous recovery cutoff does not satisfy the pilot preflight", () => {
  const value = clean(); value.pilot.recoverySweep.minutesAgo = 100;
  assert.equal(evaluatePilotHealth(value, options, now).checks.find((c) => c.id === "recovery")?.ok, false);
});
test("empty queues cannot hide a scheduler that never ran", () => {
  const value = clean(); value.push.schedulerStalled = true;
  assert.equal(evaluatePilotHealth(value, options, now).checks.find((c) => c.id === "push")?.ok, false);
});
test("WhatsApp is optional for a narrower website-only pilot", () => {
  const value = clean(); value.whatsapp.configured = false;
  assert.equal(evaluatePilotHealth(value, { whatsapp: false, livePayments: true }, now).ok, true);
  assert.equal(evaluatePilotHealth(value, options, now).ok, false);
});
test("test payments and unresolved WhatsApp actions fail the live pilot check", () => {
  const value = clean(); value.enterprise.paymentMode = "test"; value.whatsapp.queue.reviewRequired = 1;
  const result = evaluatePilotHealth(value, options, now);
  assert.equal(result.checks.find((c) => c.id === "live_payment_mode")?.ok, false);
  assert.equal(result.checks.find((c) => c.id === "whatsapp_queue")?.ok, false);
});
test("missing or malformed evidence fails closed", () => {
  for (const value of [null, {}, { enterprise: { ready: true } }]) assert.equal(evaluatePilotHealth(value, options, now).ok, false);
});
test("signed reachability or a receipt from another provider mode is not payment proof", () => {
  const value = clean(); value.enterprise.paystackWebhookMode = "test";
  assert.equal(evaluatePilotHealth(value, options, now).checks.find(c => c.id === "payment_webhook")?.ok, false);
});

test("non-finite, negative, stale and malformed recovery evidence fails closed", () => {
  for (const age of [NaN, Infinity, -Infinity, -1, 16]) {
    const value = clean(); value.pilot.recoverySweep.minutesAgo = age;
    assert.equal(evaluatePilotHealth(value, options, now).checks.find(c => c.id === "recovery")?.ok, false);
  }
  for (const time of ["invalid", new Date(now - 16 * 60_000).toISOString(), new Date(now + 2 * 60_000).toISOString()]) {
    const value = clean(); value.pilot.recoverySweep.lastRanAt = time;
    assert.equal(evaluatePilotHealth(value, options, now).checks.find(c => c.id === "recovery")?.ok, false);
  }
});
test("stale or invalid worker timestamps cannot be hidden by healthy flags", () => {
  const value = clean(); value.push.workerLastRanAt = new Date(now - 16 * 60_000).toISOString();
  value.whatsapp.queue.workerLastRanAt = "invalid";
  const result = evaluatePilotHealth(value, options, now);
  assert.equal(result.checks.find(c => c.id === "push")?.ok, false);
  assert.equal(result.checks.find(c => c.id === "whatsapp_worker")?.ok, false);
});
test("payment evidence must be a recent valid timestamp in the current mode", () => {
  for (const time of ["invalid", new Date(now - 8 * 86400_000).toISOString(), new Date(now + 2 * 60_000).toISOString()]) {
    const value = clean(); value.enterprise.paystackWebhookLastAt = time;
    assert.equal(evaluatePilotHealth(value, options, now).checks.find(c => c.id === "payment_webhook")?.ok, false);
  }
});
test("malformed backlog ages do not pass optional-channel evidence", () => {
  for (const age of [NaN, Infinity, -1]) {
    const value = { ...clean(), whatsapp: { ...clean().whatsapp, queue: { ...clean().whatsapp.queue, pending: 1, oldestPendingAgeSeconds: age } } };
    assert.equal(evaluatePilotHealth(value, options, now).checks.find(c => c.id === "whatsapp_queue")?.ok, false);
  }
});
