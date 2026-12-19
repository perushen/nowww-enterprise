import assert from "node:assert/strict";
import test from "node:test";
import { createObservation, observeHeartbeats, schedulerResult } from "../scripts/check-scheduler-heartbeats.mjs";

const start = Date.parse("2026-10-12T05:00:00Z");
const health = (recovery: number | null, push: number | null) => ({
  pilot: { recoverySweep: { errorCount: 0, lastRanAt: recovery === null ? null : new Date(recovery).toISOString() } },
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

test("operational cadence never stands in for full payment recovery", () => {
  const observation = createObservation(["operations", "push", "recovery"]);
  for (const minutes of [0, 5, 10]) {
    const at = start + minutes * 60_000;
    const sample = health(null, at);
    observeHeartbeats(observation, { ...sample, pilot: { ...sample.pilot, operationsSweep: { lastRanAt: new Date(at).toISOString(), errorCount: 0 } } }, at);
  }
  const checks = schedulerResult(observation).checks;
  assert.equal(checks.find((check: { worker: string }) => check.worker === "operations").ok, true);
  assert.equal(checks.find((check: { worker: string }) => check.worker === "recovery").ok, false);
  assert.equal(schedulerResult(observation).status, "CADENCE_UNPROVEN");
});

test("recurring partial or unreadable operational runs cannot pass worker health", () => {
  for (const sweep of [{ errorCount: 1 }, { errorCount: null }, { errorCount: 0, unreadable: true }]) {
    const observation = createObservation(["operations", "push"]);
    for (const minutes of [0, 5, 10]) {
      const at = start + minutes * 60000;
      observeHeartbeats(observation, { ...health(null, at), pilot: { operationsSweep: { ...sweep, lastRanAt: new Date(at).toISOString() } } }, at);
    }
    assert.equal(observation.operations.advances, 0);
    assert.equal(schedulerResult(observation).status, "CADENCE_UNPROVEN");
    assert.equal(observation.operations.workerHealthy, false);
  }
});

test("failed, unreadable and stale recovery runs break consecutive cadence", () => {
  for (const bad of [{ errorCount: 2 }, { unreadable: true }, { errorCount: null }, { stalled: true }]) {
    const observation = createObservation(["recovery"]);
    for (const minute of [0, 5, 10, 15, 20, 25]) {
      const now = start + minute * 60_000;
      const sample = health(now, null);
      if (minute === 10) Object.assign(sample.pilot.recoverySweep, bad);
      observeHeartbeats(observation, sample, now);
      assert.equal(schedulerResult(observation).status, minute === 25 ? "CADENCE_OBSERVED" : "CADENCE_UNPROVEN");
    }
  }
  const observation = createObservation(["recovery"]);
  for (const minute of [0, 30, 100]) {
    const at = start + minute * 60_000;
    observeHeartbeats(observation, health(at, null), at);
  }
  assert.equal(schedulerResult(observation).status, "CADENCE_UNPROVEN");
});
