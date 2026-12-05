export const NO_ACCEPTANCE_REASON = "no driver accepted within the dispatch window";

export type RideRequestPhase =
  | "payment" | "checking_payment" | "queued" | "searching" | "paused"
  | "no_match" | "offline";

export function pendingRidePhase(input: {
  paymentStatus?: string; dispatchReady: boolean; opened: boolean; allowed: boolean;
}): RideRequestPhase {
  if (input.paymentStatus === "PENDING") return "checking_payment";
  if (input.paymentStatus !== "PAID") return "payment";
  if (!input.allowed) return "paused";
  return input.dispatchReady && input.opened ? "searching" : "queued";
}

/** Never infer that the window ended from a local clock or a missing location. */
export function rideRequestPhase(input: {
  status: string; serverPhase?: RideRequestPhase | null; offline: boolean;
}): RideRequestPhase | null {
  if (input.status === "CANCELLED") return input.serverPhase === "no_match" ? "no_match" : null;
  if (input.status !== "PENDING") return null;
  if (input.offline) return "offline";
  return input.serverPhase === "no_match" || input.serverPhase === null
    ? "queued" : input.serverPhase ?? "queued";
}

export function closedRidePaymentLine(status?: string) {
  if (status === "REFUNDED") return "The refund is confirmed. Your bank may take time to reflect it.";
  if (status === "PAID") return "Payment was received. The refund is not yet confirmed.";
  if (status === "PENDING") return "Payment is still being checked. Do not try to pay again.";
  return null;
}
