import assert from "node:assert/strict";
import test from "node:test";
import { createObservation, observeHeartbeats, schedulerResult } from "../scripts/check-scheduler-heartbeats.mjs";

const start = Date.parse("2026-10-12T05:00:00Z");
const health = (recovery: number | null, push: number | null) => ({
  pilot: { recoverySweep: { lastRanAt: recovery === null ? null : new Date(recovery).toISOString() } },
  push: { workerLastRanAt: push === null ? null : new Date(push).toISOString() },
});

test("one fresh heartbeat and repeated cached samples cannot prove a schedule", () => {
  const observation = createObservation(["recovery", "push"]);
  observeHeartbeats(observation, health(start, start), start);
  observeHeartbeats(observation, health(start, start), start + 300_000);
  assert.equal(schedulerResult(observation).status, "CADENCE_UNPROVEN");
  assert.equal(observation.push.advances, 0);
});

test("two natural heartbeat advances prove each selected worker's cadence", () => {
  const observation = createObservation(["recovery", "push"]);
  for (const minutes of [0, 5, 10]) {
    const at = start + minutes * 60_000;
    observeHeartbeats(observation, health(at, at), at);
  }
  assert.equal(schedulerResult(observation).status, "CADENCE_OBSERVED");
  assert.ok(schedulerResult(observation).checks.every((check: { advances: number }) => check.advances === 2));
});

test("WhatsApp progress cannot conceal stalled commerce workers", () => {
  const observation = createObservation(["recovery", "push", "whatsapp"]);
  for (const minutes of [0, 5, 10]) {
    const at = start + minutes * 60_000;
    observeHeartbeats(observation, { ...health(null, null), whatsapp: { queue: { workerLastRanAt: new Date(at).toISOString() } } }, at);
  }
  assert.equal(schedulerResult(observation).status, "CADENCE_UNPROVEN");
  assert.equal(schedulerResult(observation).checks.find((check: { worker: string }) => check.worker === "whatsapp").ok, true);
});

test("expired, invalid, regressing or far-future timestamps cannot pass", () => {
  for (const bad of [null, start - 16 * 60_000, start + 120_000]) {
    const observation = createObservation(["push"]);
    observeHeartbeats(observation, health(null, bad), start);
    assert.equal(schedulerResult(observation).status, "CADENCE_UNPROVEN");
    assert.equal(observation.push.recent, false);
  }
  const observation = createObservation(["push"]);
  observeHeartbeats(observation, health(null, start), start);
  observeHeartbeats(observation, health(null, start - 1000), start);
  assert.equal(observation.push.advances, 0);
  assert.equal(observation.push.recent, false);
});

test("unknown or empty worker selections are refused", () => {
  assert.throws(() => createObservation([]));
  assert.throws(() => createObservation(["payment"]));
});
