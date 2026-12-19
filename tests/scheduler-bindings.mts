import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { checkSchedulerBindings } from "../scripts/check-scheduler-bindings.mjs";

const env = { APP_URL: "https://nowww.example/", CRON_SECRET: "synthetic-local-secret" };
const body = () => ({ service: "nowww-enterprise", db: "up", pilot: { recoverySweep: {
  lastRanAt: new Date().toISOString(),
}, operationsSweep: { lastRanAt: new Date().toISOString() } }, push: { workerLastRanAt: new Date().toISOString() }, privateData: "synthetic-person@example.invalid" });

test("binding check sends one credential-free GET to public health and never invokes a worker", async () => {
  const calls: string[] = [];
  const result = await checkSchedulerBindings(env, async (url: RequestInfo | URL, options: RequestInit = {}) => {
    calls.push(String(url));
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers, undefined);
    assert.equal(options.body, undefined);
    assert.doesNotMatch(JSON.stringify(options), /synthetic-local-secret/);
    return Response.json(body());
  });
  assert.deepEqual(calls, ["https://nowww.example/api/health"]);
  assert.equal(result.ok, true);
  assert.equal(result.workersInvoked, false);
  assert.equal(result.deployedCredentialMatch, "UNVERIFIED");
  assert.equal(result.cadence, "RECENT_RECEIPTS_CADENCE_UNVERIFIED");
  assert.doesNotMatch(JSON.stringify(result), /synthetic-local-secret|synthetic-person/);
});

test("missing cron binding fails even when public health works", async () => {
  const result = await checkSchedulerBindings({ ...env, CRON_SECRET: " " }, async () => Response.json(body()));
  assert.equal(result.bindings.cronSecretPresent, false);
  assert.equal(result.publicHealthReadable, true);
  assert.equal(result.ok, false);
});

test("unsafe or malformed app origins fail before any HTTP request or value logging", async () => {
  for (const APP_URL of ["", "http://nowww.example", "https://user:synthetic-local-secret@nowww.example",
    "https://nowww.example/path", "https://nowww.example?token=synthetic-local-secret", "synthetic-local-secret"]) {
    let calls = 0;
    const result = await checkSchedulerBindings({ ...env, APP_URL }, async () => { calls++; return Response.json(body()); });
    assert.equal(calls, 0);
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /synthetic-local-secret/);
  }
});

test("expired receipts stay visibly unproven despite present bindings", async () => {
  const result = await checkSchedulerBindings(env, async () => Response.json({ service: "nowww-enterprise", db: "up" }));
  assert.equal(result.configured, true);
  assert.equal(result.ok, true, "check mode validates access, not operational completion");
  assert.equal(result.cadence, "STALLED_OR_UNVERIFIED");
  assert.equal(result.health.pushRecent, false);
});

test("upstream error bodies and failed transports are not included in the report", async () => {
  const failure = async () => { throw new Error("synthetic-local-secret synthetic-person@example.invalid"); };
  for (const fetchHealth of [failure, async () => Response.json({ private: "synthetic-person@example.invalid" }, { status: 500 })]) {
    const result = await checkSchedulerBindings(env, fetchHealth);
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /synthetic-local-secret|synthetic-person/);
  }
});

test("manual workflow defaults to check, source schedule excludes money recovery and permits explicit opt-out", () => {
  const source = readFileSync(new URL("../.github/workflows/recovery-sweep.yml", import.meta.url), "utf8");
  assert.match(source, /mode:[\s\S]*?default: check/);
  assert.match(source, /if: github.event_name == 'workflow_dispatch' && inputs.mode == 'check'/);
  assert.match(source, /if: github.event_name == 'schedule' \|\| inputs.mode == 'run'/);
  assert.match(source, /vars.NOWWW_GITHUB_SCHEDULER_ENABLED != 'false'/);
  assert.match(source, /NOWWW_SCHEDULED_WORKERS:.*github.event_name == 'schedule' && 'operations push whatsapp' \|\| inputs.workers/);
  assert.match(source, /timeout-minutes: 8/);
});

test("the emergency opt-out can be diagnosed without inspecting repository variable metadata", async () => {
  const result = await checkSchedulerBindings({ ...env, NOWWW_GITHUB_SCHEDULER_ENABLED: "false" }, async () => Response.json(body()));
  assert.equal(result.scheduleEnabledBySource, false);
  assert.equal(result.workersInvoked, false);
});
