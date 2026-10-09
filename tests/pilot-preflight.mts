import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePilotHealth } from "../lib/pilot-preflight";

const clean = () => ({ db: "up", enterprise: {
  ready: true, blocking: [], adminLocked: true, emailSignInProven: true, emailSignInLastAt: "2026-10-05T12:00:00Z",
  paymentsConfigured: true, paymentProvider: "paystack", paymentMode: "live",
  paystackWebhookProven: true, paystackWebhookLastAt: "2026-10-05T12:00:00Z",
}, pilot: { recoverySweepConfigured: true, recoverySweep: { stalled: false, lastRanAt: "2026-10-05T12:00:00Z", minutesAgo: 4 } },
push: { workerStalled: false, abandoned: 0, schedulerStalled: false, workerLastRanAt: "2026-10-05T12:00:00Z" },
whatsapp: { configured: true, inboundConfigured: true, webhookLastAt: "2026-10-05T12:00:00Z", queue: {
  workerStalled: false, workerLastRanAt: "2026-10-05T12:00:00Z", pending: 0, failed: 0, reviewRequired: 0,
} } });
const options = { whatsapp: true, livePayments: true };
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
  assert.equal(evaluatePilotHealth(value, { whatsapp: false, livePayments: true }).ok, true);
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

test("Yoco can satisfy pilot payment gates only with its own matched signed receipt", () => {
  const value = clean() as unknown as Record<string, unknown>;
  const enterprise = value.enterprise as Record<string, unknown>;
  enterprise.paymentProvider = "yoco";
  assert.equal(evaluatePilotHealth(value, options).checks.find(c => c.id === "payment_webhook")?.ok, false);
  enterprise.yocoWebhookProven = true; enterprise.yocoWebhookLastAt = "2026-10-05T12:00:00Z";
  assert.equal(evaluatePilotHealth(value, options).ok, true);
});
