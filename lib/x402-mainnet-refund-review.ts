/** Read-only NOWWW treasury refund triage. No private key, transfer or
 * refund-status mutation is present. An internal REFUNDED flag alone is NOT
 * evidence that USDC returned to the payer on Base.
 */
export type MainnetRefundReview = "NONE" | "REFUND_REVIEW" | "REFUND_DUE" | "UNVERIFIED_REFUND";
export function mainnetRefundReview(input: {
  bookingStatus: string;
  paymentStatus: string;
  intentStatus: string;
  independentlySettled: boolean;
  originalTransaction: string | null;
  refundTransaction?: string | null;
  refundIndependentlyVerified?: boolean;
}): MainnetRefundReview {
  const provedOriginal = input.independentlySettled &&
    /^0x[0-9a-fA-F]{64}$/.test(input.originalTransaction ?? "") &&
    input.intentStatus === "PAID";
  const provedRefund = input.refundIndependentlyVerified === true &&
    /^0x[0-9a-fA-F]{64}$/.test(input.refundTransaction ?? "");
  if (input.paymentStatus === "REFUNDED") return provedRefund ? "NONE" : "UNVERIFIED_REFUND";
  if (input.bookingStatus === "CANCELLED" && provedOriginal)
    return provedRefund ? "NONE" : "REFUND_DUE";
  if (input.bookingStatus === "CANCELLED" && input.intentStatus !== "PREPARED")
    return "REFUND_REVIEW";
  return "NONE";
}

/** A balanced ledger is not sufficient to close a cancelled paid order.
 * Pending refunds must appear in the same exception queue as ledger mismatches.
 */
export function requiresMainnetOperatorReview(reconciled: boolean, refundReview: MainnetRefundReview): boolean {
  return !reconciled || refundReview !== "NONE";
}
