/** Provider-specific customer copy; a token-return review is not a bank refund. */
export function paymentRefundCopy(provider: string | null | undefined, status?: string | null) {
  if (provider === "x402") return {
    title: status === "REFUNDED" ? "Check the test-token refund record" : "Test-token refund needs review",
    body: "No test-token return transfer has been confirmed here. Contact support to review the original payment and refund record. No bank refund applies.",
    cancelNotice: " A separate test-token refund needs review; no return transfer is confirmed.",
  };
  return {
    title: status === "REFUNDED" ? "Refund sent to your bank" : "We're arranging your refund",
    body: "Your bank decides when it shows on your statement; this can take several business days.",
    cancelNotice: " A refund to your card is requested straight away.",
  };
}
