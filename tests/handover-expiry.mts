import assert from "node:assert/strict";
import test from "node:test";
import { handoverCodeTtlSeconds, handoverCodeValidity, initializeHandoverCodes, refreshHandoverTiming } from "../lib/otp";

const now = new Date("2026-10-14T12:00:00Z");
const originalTtl = process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS;
test.after(() => { if (originalTtl === undefined) delete process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS; else process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS = originalTtl; });
delete process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS;

test("payment activation gives stage-specific bounded timing without storing any secret in metadata", () => {
  const meta = initializeHandoverCodes({ route: { distanceKm: 5 }, vehicleIdentity: { plate: "CI123" } }, { type: "DELIVERY", otpCode: "123456", pickupCode: "654321" }, now);
  assert.deepEqual(meta.handoverCodes, { pickup: { issuedAt: now.toISOString(), expiresAt: "2026-10-14T12:30:00.000Z" }, delivery: { issuedAt: now.toISOString(), expiresAt: "2026-10-14T12:30:00.000Z" } });
  assert.deepEqual(meta.route, { distanceKm: 5 });
  assert.equal(JSON.stringify(meta).includes("123456"), false); assert.equal(JSON.stringify(meta).includes("654321"), false);
  const ride = initializeHandoverCodes({}, { type: "RIDE", otpCode: "123456" }, now);
  assert.equal((ride.handoverCodes as Record<string, unknown>).delivery, undefined);
});

test("an issued code expires at its exact boundary and cannot be issued in the future", () => {
  const aiAgentLog = initializeHandoverCodes({}, { type: "RIDE", otpCode: "123456" }, now);
  assert.equal(handoverCodeValidity({ type: "RIDE", aiAgentLog }, "pickup", now.getTime() + 1799999).valid, true);
  assert.equal(handoverCodeValidity({ type: "RIDE", aiAgentLog }, "pickup", now.getTime() + 1800000).valid, false);
  assert.equal(handoverCodeValidity({ type: "RIDE", aiAgentLog }, "pickup", now.getTime() - 1).valid, false);
});

test("legacy codes have a bounded payment or creation window and missing dates fail closed", () => {
  assert.equal(handoverCodeValidity({ type: "RIDE", paidAt: now }, "pickup", now.getTime() + 1800000).valid, false);
  assert.equal(handoverCodeValidity({ type: "RIDE", createdAt: now }, "pickup", now.getTime()).valid, true);
  assert.equal(handoverCodeValidity({ type: "RIDE" }, "pickup", now.getTime()).valid, false);
  assert.equal(handoverCodeValidity({ type: "RIDE", paidAt: new Date(now.getTime() + 1) }, "pickup", now.getTime()).valid, false);
  assert.equal(handoverCodeValidity({ type: "RIDE", paidAt: now, aiAgentLog: { handoverCodes: { pickup: { issuedAt: "broken" } } } }, "pickup", now.getTime()).valid, false);
});

test("renewal changes one timing window while preserving the other stage and the signed fare", () => {
  const original = initializeHandoverCodes({ totalCents: 10000 }, { type: "DELIVERY", otpCode: "123456", pickupCode: "654321" }, now);
  const refreshed = refreshHandoverTiming(original, "pickup", new Date(now.getTime() + 60000));
  assert.deepEqual((refreshed.handoverCodes as Record<string, unknown>).delivery, (original.handoverCodes as Record<string, unknown>).delivery);
  assert.equal(refreshed.totalCents, 10000);
  assert.equal(handoverCodeValidity({ type: "DELIVERY", aiAgentLog: refreshed }, "pickup", now.getTime() + 1800000).valid, true);
  assert.equal(handoverCodeValidity({ type: "DELIVERY", aiAgentLog: refreshed }, "delivery", now.getTime() + 1800000).valid, false);
});

test("configured TTL bounds old timing and malformed configuration cannot remove expiry", () => {
  const aiAgentLog = initializeHandoverCodes({}, { type: "RIDE", otpCode: "123456" }, now);
  process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS = "60";
  assert.equal(handoverCodeValidity({ type: "RIDE", aiAgentLog }, "pickup", now.getTime() + 60000).valid, false);
  for (const raw of ["0", "NaN", "-1", "86401", "1.5"]) {
    process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS = raw;
    assert.equal(handoverCodeTtlSeconds(), 1800);
  }
  delete process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS;
});
