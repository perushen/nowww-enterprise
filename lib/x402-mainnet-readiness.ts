/**
 * Production x402 preflight. This module MUST NOT initiate, verify, or settle
 * a transfer. It intentionally does not alter the testnet checkout switch.
 *
 * Required before implementing a production executor: legal/payment-flow
 * approval, verified treasury address, bounded ZAR quotation, reconciliation
 * and refund operations, and a reviewed merchant/driver settlement model.
 */
export const X402_MAINNET_NETWORK = "eip155:8453" as const;
export const X402_MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
export type X402MainnetPreflight = {
  ready: boolean;
  blockers: string[];
  network: typeof X402_MAINNET_NETWORK;
  asset: typeof X402_MAINNET_USDC;
};

type Configuration = Readonly<Record<string, string | undefined>>;
const validAddress = (a?: string) => Boolean(a && /^0x[0-9a-fA-F]{40}$/.test(a) && !/^0x0{40}$/i.test(a));

/**
 * Explicit operational attestations are necessary, never sufficient:
 * a human review of supporting evidence and production implementation
 * remain mandatory. No flag exported here permits real-money execution.
 */
export function inspectX402MainnetReadiness(
  env: Configuration = process.env,
  now: Date = new Date(),
): X402MainnetPreflight {
  const blockers: string[] = [];
  if (!validAddress(env.NOWWW_X402_MAINNET_PAY_TO)) blockers.push("Verified business-controlled mainnet receiver missing.");
  if (env.NOWWW_X402_MAINNET_RECEIVER_VERIFIED !== "true") blockers.push("Receiver ownership evidence not approved.");
  if (env.NOWWW_X402_MAINNET_FUNDS_FLOW_APPROVED !== "true") blockers.push("Merchant/driver funds-flow and applicable compliance not approved.");
  if (env.NOWWW_X402_MAINNET_REFUND_RUNBOOK_APPROVED !== "true") blockers.push("Refund and exception transfer responsibilities not approved.");
  if (env.NOWWW_X402_MAINNET_RECONCILIATION_APPROVED !== "true") blockers.push("Onchain-to-ledger reconciliation not verified.");
  if (env.NOWWW_X402_MAINNET_FACILITATOR_APPROVED !== "true") blockers.push("Mainnet facilitator/service terms not approved.");
  if (env.NOWWW_X402_MAINNET_CANARY_APPROVED !== "true") blockers.push("Separate real-money canary authorization not present.");
  // Never accept a unit-test fixture or stale exchange rate as a live price.
  const observed = Date.parse(env.NOWWW_X402_MAINNET_RATE_OBSERVED_AT ?? "");
  const expires = Date.parse(env.NOWWW_X402_MAINNET_RATE_EXPIRES_AT ?? "");
  if (!Number.isFinite(observed) || !Number.isFinite(expires) ||
      observed > now.getTime() || expires <= now.getTime() ||
      expires - observed > 60_000 ||
      !env.NOWWW_X402_MAINNET_RATE_SOURCE?.trim()) {
    blockers.push("Live independently sourced ZAR/USDC quotation is missing or stale.");
  }
  if (env.NOWWW_X402_MAINNET_ENABLED !== "true") blockers.push("Mainnet remains administratively disabled.");
  // Deliberately never claims executable readiness: this release has no
  // audited real-money settlement adapter, even if every flag is set.
  blockers.push("Production payment executor and independent settlement acceptance are not implemented.");
  return { ready: false, blockers, network: X402_MAINNET_NETWORK, asset: X402_MAINNET_USDC };
}
