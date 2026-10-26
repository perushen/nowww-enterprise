import assert from "node:assert/strict";
import test from "node:test";
import { inspectX402MainnetReadiness, X402_MAINNET_NETWORK, X402_MAINNET_USDC } from "../lib/x402-mainnet-readiness";

test("production x402 is fail-closed with no configuration", () => {
  const result = inspectX402MainnetReadiness({}, new Date("2026-10-25T12:00:00Z"));
  assert.equal(result.ready, false);
  assert.equal(result.network, X402_MAINNET_NETWORK);
  assert.equal(result.asset, X402_MAINNET_USDC);
  assert.ok(result.blockers.length >= 7);
});
test("all configured flags still cannot enable live settlement without independent acceptance", () => {
  const now = new Date("2026-10-25T12:00:00Z");
  const env = {
    NOWWW_X402_MAINNET_PAY_TO: "0x1111111111111111111111111111111111111111",
    NOWWW_X402_MAINNET_RECEIVER_VERIFIED: "true",
    NOWWW_X402_MAINNET_FUNDS_FLOW_APPROVED: "true",
    NOWWW_X402_MAINNET_REFUND_RUNBOOK_APPROVED: "true",
    NOWWW_X402_MAINNET_RECONCILIATION_APPROVED: "true",
    NOWWW_X402_MAINNET_FACILITATOR_APPROVED: "true",
    NOWWW_X402_MAINNET_CANARY_APPROVED: "true",
    NOWWW_X402_MAINNET_RATE_FEED_APPROVED: "true",
    NOWWW_X402_MAINNET_RATE_EXECUTION_RISK_ACCEPTED: "true",
    COINGECKO_DEMO_API_KEY: "isolated-test-key",
    NOWWW_X402_MAINNET_ENABLED: "true",
  };
  assert.deepEqual(inspectX402MainnetReadiness(env, now).blockers, [
    "Production payment executor and independent settlement acceptance are not implemented.",
  ]);
  assert.equal(inspectX402MainnetReadiness(env, now).ready, false);
  assert.ok(inspectX402MainnetReadiness({ ...env, COINGECKO_DEMO_API_KEY: "" }, now).blockers.some(x => x.includes("feed")));
  assert.ok(inspectX402MainnetReadiness({ ...env, NOWWW_X402_MAINNET_RATE_EXECUTION_RISK_ACCEPTED: "false" }, now).blockers.some(x => x.includes("risk")));
  // A live quote cannot be kept in deployment environment variables.
  // A separately approved quote is fetched afresh before each signing request.
  assert.equal(inspectX402MainnetReadiness(env, new Date("2026-10-26T12:00:00Z")).ready, false);
});
