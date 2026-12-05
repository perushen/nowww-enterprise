import assert from "node:assert/strict";
import test from "node:test";
import { POLICIES, callerKey, consume, enforce, resetRateLimits } from "../lib/rate-limit";

// Isolated. Proves that the limiter counts the right caller, refuses politely
// with something a client can act on, and recovers when the window passes.

const policy = { limit: 3, windowMs: 60_000 };

const req = (headers: Record<string, string> = {}) =>
  new Request("https://nowww.invalid/api/test", { headers });

test("a caller gets exactly their allowance, then a refusal", () => {
  resetRateLimits();
  const now = 1_000_000;
  for (let i = 0; i < policy.limit; i++) {
    const verdict = consume("k", policy, now);
    assert.equal(verdict.allowed, true, `request ${i + 1} should be allowed`);
    assert.equal(verdict.remaining, policy.limit - i - 1);
  }
  const refused = consume("k", policy, now);
  assert.equal(refused.allowed, false);
  assert.equal(refused.remaining, 0);
  assert.ok(refused.retryAfterSeconds > 0, "a refusal must say when to come back");
});

test("the window reopens rather than locking someone out permanently", () => {
  resetRateLimits();
  const now = 2_000_000;
  for (let i = 0; i < policy.limit; i++) consume("k", policy, now);
  assert.equal(consume("k", policy, now).allowed, false);
  assert.equal(consume("k", policy, now + policy.windowMs + 1).allowed, true);
});

test("one caller cannot spend another caller's allowance", () => {
  resetRateLimits();
  const now = 3_000_000;
  for (let i = 0; i < policy.limit; i++) consume("a", policy, now);
  assert.equal(consume("a", policy, now).allowed, false);
  assert.equal(consume("b", policy, now).allowed, true, "a second caller is unaffected");
});

test("an authenticated caller is counted by account, not by address", () => {
  const fromOffice = callerKey(req({ "x-forwarded-for": "10.0.0.1" }), "driver");
  const fromRoad = callerKey(req({ "x-forwarded-for": "41.9.9.9" }), "driver");
  assert.equal(fromOffice, fromRoad, "changing network must not reset the allowance");
  assert.equal(fromOffice, "user:driver");
});

test("an anonymous caller falls back to the forwarded address", () => {
  assert.equal(callerKey(req({ "x-forwarded-for": "41.9.9.9, 10.0.0.1" })), "ip:41.9.9.9");
  assert.equal(callerKey(req({ "x-real-ip": "41.9.9.9" })), "ip:41.9.9.9");
  // No header at all still yields a key, so the limiter never crashes a request.
  assert.equal(callerKey(req()), "ip:unknown");
});

test("a refusal is a 429 a client can actually act on", async () => {
  resetRateLimits();
  const policyName = "support" as const;
  let last: Response | null = null;
  for (let i = 0; i < POLICIES[policyName].limit + 1; i++) {
    last = enforce(req(), policyName, "customer");
  }
  assert.ok(last, "the allowance should have been exhausted");
  assert.equal(last!.status, 429);
  const retryAfter = Number(last!.headers.get("Retry-After"));
  assert.ok(retryAfter > 0, "Retry-After tells a client when to come back");
  const payload = await last!.json();
  assert.ok(payload.error, "and the body says so in words");
  assert.equal(payload.retryAfterSeconds, retryAfter);
});

test("enforce returns nothing while the caller is within their allowance", () => {
  resetRateLimits();
  assert.equal(enforce(req(), "checkout", "customer"), null);
});

test("policies are distinct, so exhausting one does not close another", () => {
  resetRateLimits();
  for (let i = 0; i < POLICIES.support.limit + 1; i++) enforce(req(), "support", "customer");
  assert.equal(enforce(req(), "support", "customer")?.status, 429);
  assert.equal(enforce(req(), "checkout", "customer"), null, "checkout is a separate budget");
});

test("the billed policies are the tightest, and telemetry is not throttled", () => {
  // Routing is charged per call, so it must be stricter than ordinary reads.
  assert.ok(POLICIES.routing.limit < POLICIES.publicRead.limit);
  // A driver reports every twenty seconds, which is three per minute. The limit
  // has to leave real headroom or tracking would fail in normal use.
  assert.ok(POLICIES.telemetry.limit >= 60);
});
