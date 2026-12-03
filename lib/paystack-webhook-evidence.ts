/** Administrative receipt scope only; not a settlement or payment gate. */
export function paystackWebhookReceiptScope(mode: "test" | "live" | "unset"): "paystack:test" | "paystack:live" | null {
  if (mode === "test") return "paystack:test";
  if (mode === "live") return "paystack:live";
  return null;
}
