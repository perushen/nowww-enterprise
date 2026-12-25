import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePilotHealth } from "../lib/pilot-preflight";
import { paystackWebhookReceiptScope } from "../lib/paystack-webhook-evidence";

const NOW = Date.parse("2026-10-05T12:04:00Z");
const clean = () => ({ ok: true, service: "nowww-enterprise", db: "up", enterprise: {
  ready: true, readinessStatus: "CONFIG_CLEAN_UNVERIFIED", blocking: [], adminLocked: true, emailSignInProven: true, emailSignInLastAt: "2026-10-05T12:00:00Z",
  paymentsConfigured: true, paymentProvider: "paystack", paymentMode: "live",
  paystackWebhookProven: true, paystackWebhookLastAt: "2026-10-05T12:00:00Z", paystackWebhookMode: "live",
}, pilot: { recoverySweepConfigured: true, recoverySweep: { errorCount: 0, stalled: false, lastRanAt: "2026-10-05T12:00:00Z", minutesAgo: 4 } },
push: { workerStalled: false, abandoned: 0, schedulerStalled: false, workerLastRanAt: "2026-10-05T12:00:00Z" },
whatsapp: { configured: true, inboundConfigured: true, webhookLastAt: "2026-10-05T12:00:00Z", customerInboundLastAt: "2026-10-05T12:00:00Z", queue: {
  workerStalled: false, workerLastRanAt: "2026-10-05T12:00:00Z", pending: 0, failed: 0, reviewRequired: 0,
} } });
const options = { whatsapp: true, livePayments: true, nowMs: NOW };
test("passing automated evidence still requires customer UAT", () => {
  const result = evaluatePilotHealth(clean(), options);
  assert.equal(result.ok, true); assert.equal(result.status, "CHECKS_PASSED_UAT_REQUIRED");
});
test("a webhook flag cannot satisfy signed-delivery evidence", () => {
  const value = clean(); value.enterprise.paystackWebhookProven = false;
  const result = evaluatePilotHealth(value, options);
  assert.equal(result.ok, false); assert.equal(result.checks.find((c) => c.id === "payment_webhook")?.ok, false);
});
test("the former generous recovery cutoff does not satisfy the pilot preflight", () => {
  const value = clean(); value.pilot.recoverySweep.minutesAgo = 100;
  assert.equal(evaluatePilotHealth(value, options).checks.find((c) => c.id === "recovery")?.ok, false);
});
test("empty queues cannot hide a scheduler that never ran", () => {
  const value = clean(); value.push.schedulerStalled = true;
  assert.equal(evaluatePilotHealth(value, options).checks.find((c) => c.id === "push")?.ok, false);
});
test("WhatsApp is optional for a narrower website-only pilot", () => {
  const value = clean(); value.whatsapp.configured = false;
  assert.equal(evaluatePilotHealth(value, { whatsapp: false, livePayments: true, nowMs: NOW }).ok, true);
  assert.equal(evaluatePilotHealth(value, options).ok, false);
});
test("test payments and unresolved WhatsApp actions fail the live pilot check", () => {
  const value = clean(); value.enterprise.paymentMode = "test"; value.whatsapp.queue.reviewRequired = 1;
  const result = evaluatePilotHealth(value, options);
  assert.equal(result.checks.find((c) => c.id === "live_payment_mode")?.ok, false);
  assert.equal(result.checks.find((c) => c.id === "whatsapp_queue")?.ok, false);
});
test("missing or malformed evidence fails closed", () => {
  for (const value of [null, {}, { enterprise: { ready: true } }]) assert.equal(evaluatePilotHealth(value, options).ok, false);
});

test("stalled flags and a claimed age cannot mask stale, future or malformed heartbeats", () => {
  for (const timestamp of ["2026-10-05T11:48:59.999Z", "2026-10-05T12:04:00.001Z", "invalid"]) {
    const value = clean();
    value.pilot.recoverySweep.lastRanAt = timestamp;
    value.push.workerLastRanAt = timestamp;
    value.whatsapp.queue.workerLastRanAt = timestamp;
    const result = evaluatePilotHealth(value, options);
    assert.deepEqual(result.checks.filter(c => !c.ok).map(c => c.id), ["recovery", "push", "whatsapp_worker"]);
  }
});

test("heartbeat cutoff includes the exact 15-minute boundary; claimed age must be nonnegative", () => {
  const value = clean();
  value.pilot.recoverySweep.lastRanAt = "2026-10-05T11:49:00Z";
  value.pilot.recoverySweep.minutesAgo = 15;
  assert.equal(evaluatePilotHealth(value, options).ok, true);
  value.pilot.recoverySweep.minutesAgo = -1;
  assert.equal(evaluatePilotHealth(value, options).checks.find(c => c.id === "recovery")?.ok, false);
});

test("an age on its own cannot certify a missing, negative or noninteger WhatsApp backlog", () => {
  for (const pending of [undefined, -1, 0.5]) {
    const value = clean();
    const input = { ...value, whatsapp: { ...value.whatsapp, queue: { ...value.whatsapp.queue, pending, oldestPendingAgeSeconds: 10 } } };
    assert.equal(evaluatePilotHealth(input, options).checks.find(c => c.id === "whatsapp_queue")?.ok, false);
  }
});



test("test or unscoped webhook evidence cannot clear live Paystack readiness", () => {
  for (const paystackWebhookMode of ["test", null, undefined]) {
    const value = clean();
    const input = { ...value, enterprise: { ...value.enterprise, paystackWebhookMode } };
    assert.equal(evaluatePilotHealth(input, options).checks.find(c => c.id === "payment_webhook")?.ok, false);
  }
});

test("a test receipt can only qualify for test-mode transport evidence", () => {
  const value = clean();
  value.enterprise.paymentMode = "test";
  value.enterprise.paystackWebhookMode = "test";
  assert.equal(evaluatePilotHealth(value, { ...options, livePayments: false }).ok, true);
  assert.equal(evaluatePilotHealth(value, options).checks.find(c => c.id === "live_payment_mode")?.ok, false);
  assert.equal(paystackWebhookReceiptScope("test"), "paystack:test");
  assert.equal(paystackWebhookReceiptScope("live"), "paystack:live");
  assert.equal(paystackWebhookReceiptScope("unset"), null);
});


test("WhatsApp status callbacks cannot clear customer-inbound readiness", () => {
  const value = clean();
  const input = { ...value, whatsapp: { ...value.whatsapp, customerInboundLastAt: null } };
  const result = evaluatePilotHealth(input, options);
  assert.equal(result.checks.find(c => c.id === "whatsapp_webhook")?.ok, true);
  assert.equal(result.checks.find(c => c.id === "whatsapp_customer_inbound")?.ok, false);
  assert.equal(evaluatePilotHealth(input, { ...options, whatsapp: false }).ok, true);
});

test("recent recovery requires a proven zero error count", () => {
  for (const errorCount of [undefined, null, 1, "0"]) {
    const value = clean();
    Object.assign(value.pilot.recoverySweep, { errorCount });
    assert.equal(evaluatePilotHealth(value, options).ok, false);
  }
});

test("health must identify the NOWWW service and explicitly confirm database health", () => {
  for (const overrides of [
    { service: undefined }, { service: "another-app" }, { ok: false }, { ok: undefined }, { ok: "true" },
  ]) {
    assert.equal(evaluatePilotHealth({ ...clean(), ...overrides }, options).ok, false);
  }
});

test("contradictory or missing configuration status cannot certify readiness", () => {
  for (const readinessStatus of [undefined, "BLOCKED", "READY", ""]) {
    const value = clean();
    assert.equal(evaluatePilotHealth({ ...value, enterprise: { ...value.enterprise, readinessStatus } }, options).ok, false);
  }
});
