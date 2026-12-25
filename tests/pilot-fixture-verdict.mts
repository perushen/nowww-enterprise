import assert from "node:assert/strict";
import test from "node:test";
import { evaluateFixtureVerdict, type FixtureGate } from "../scripts/pilot-fixture-verdict";

const IDs = [
  "health.http", "health.db", "health.ready", "health.admin_lock",
  "health.payments", "health.live_notify", "sec.stats", "sec.users", "sec.anon_bookings", "pay.providers",
  "flow.register_customer", "flow.register_general", "flow.approve_general",
  "flow.online", "flow.quote", "flow.ride", "flow.otp_issued", "flow.pay",
  "flow.pay_claimable", "flow.accept", "flow.otp_gate", "flow.complete",
  "merch.register", "merch.approve", "merch.catalogue", "merch.order",
  "merch.pay", "merch.ack", "notify.customer", "notify.general", "notify.merchant",
  "db.ride", "db.order", "payouts.none_stuck",
] as const;
const gate = (id: string, category: FixtureGate["category"] = "blocker", ok = true): FixtureGate =>
  ({ id, category, ok, title: id, detail: "" });
const all = () => IDs.map(id => gate(id));

test("empty and partial scorecards are incomplete, not clean passes", () => {
  for (const evidence of [[], [gate("health.http")]]) {
    const result = evaluateFixtureVerdict(evidence);
    assert.equal(result.status, "FIXTURE_INCOMPLETE");
    assert.equal(result.exitCode, 1);
    assert.ok(result.missing.includes("merch.order"));
  }
});

test("a completed synthetic scorecard can only pass with UAT still required", () => {
  assert.deepEqual(evaluateFixtureVerdict([...all(), gate("health.verified", "skipped", false)]), {
    status: "FIXTURE_CHECKS_PASSED_UAT_REQUIRED", exitCode: 0,
    missing: [], duplicate: [], blockerFailures: [], pilotFailures: [], skipped: [],
  });
});

test("every required synthetic check must be present, passed, and a blocker", () => {
  for (const id of IDs) {
    for (const replacement of [[], [gate(id, "skipped", true)], [gate(id, "nice", true)]]) {
      const result = evaluateFixtureVerdict([...all().filter(g => g.id !== id), ...replacement]);
      assert.equal(result.status, "FIXTURE_INCOMPLETE", id);
      assert.equal(result.exitCode, 1);
      assert.ok(result.missing.includes(id), id);
    }
  }
});

test("a failed blocker remains blocked even with other missing checks", () => {
  const result = evaluateFixtureVerdict([gate("merch.order", "blocker", false)]);
  assert.equal(result.status, "FIXTURE_BLOCKED");
  assert.equal(result.exitCode, 1);
  assert.equal(result.blockerFailures[0].id, "merch.order");
});

test("missing database, failed pilot gates, and duplicate evidence cannot pass", () => {
  for (const item of [gate("db.integrity", "skipped", false), gate("health.mapbox", "pilot", false),
    gate("merch.order")]) {
    const result = evaluateFixtureVerdict([...all(), item]);
    assert.equal(result.status, "FIXTURE_INCOMPLETE");
    assert.equal(result.exitCode, 1);
  }
});
