/**
 * x402 mainnet lifecycle policy. Pure state validation; the production
 * executor is deliberately absent. Callers must lock the intent row and
 * append a unique durable event in the SAME database transaction as updates.
 */
export const MAINNET_STATES = ["PREPARED", "VERIFYING", "SETTLING", "UNKNOWN", "SETTLED", "PAID", "REJECTED"] as const;
export type MainnetState = typeof MAINNET_STATES[number];
export type MainnetTransition = Readonly<{
  previous: MainnetState;
  next: MainnetState;
  source: "customer" | "verification" | "settlement" | "reconciliation" | "accounting";
  confirmedReceipt: boolean;
}>;
const allowed: Readonly<Record<MainnetState, readonly MainnetState[]>> = {
  PREPARED: ["VERIFYING", "REJECTED"],
  VERIFYING: ["SETTLING", "UNKNOWN", "REJECTED"],
  SETTLING: ["SETTLED", "UNKNOWN"],
  UNKNOWN: ["SETTLED", "REJECTED"],
  SETTLED: ["PAID"],
  PAID: [],
  REJECTED: [],
};
export function authorizeMainnetTransition(input: MainnetTransition): boolean {
  if (!allowed[input.previous]?.includes(input.next)) return false;
  if (input.next === "SETTLED" || input.next === "PAID") {
    if (!input.confirmedReceipt) return false;
    return input.next === "PAID" ? input.source === "accounting" : input.source === "settlement" || input.source === "reconciliation";
  }
  if (input.previous === "UNKNOWN") return input.source === "reconciliation";
  if (input.next === "SETTLING") return input.source === "verification";
  if (input.next === "VERIFYING") return input.source === "customer";
  if (input.next === "UNKNOWN") return input.source === "verification" || input.source === "settlement";
  return input.source === "verification" || input.source === "reconciliation";
}
export type MainnetRecoveryAction = "READ_ORIGINAL" | "RECONCILE" | "POST_ACCOUNTING" | "NONE";
/** No unknown or settled result may trigger a fresh signature or transfer. */
export function nextMainnetRecoveryAction(state: MainnetState): MainnetRecoveryAction {
  if (state === "UNKNOWN" || state === "SETTLING" || state === "VERIFYING") return "RECONCILE";
  if (state === "SETTLED") return "POST_ACCOUNTING";
  if (state === "PREPARED") return "READ_ORIGINAL";
  return "NONE";
}
