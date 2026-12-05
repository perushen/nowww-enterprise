/** Only the selected provider's HTTPS hosted checkout may receive navigation. */
export function safeCheckoutUrl(value: unknown, provider: unknown) {
  if (typeof value !== "string") throw new Error("Checkout did not return an address.");
  const url = new URL(value);
  const host = provider === "paystack" ? "checkout.paystack.com" : provider === "stripe" ? "checkout.stripe.com" : null;
  if (!host || url.protocol !== "https:" || url.hostname !== host || url.port || url.username || url.password) throw new Error("Unexpected checkout address. Continue from Orders.");
  return url.href;
}

/** Native checkout always hands a real attempt to the system browser so the
 * provider can offer the payment methods actually eligible for the device.
 * Local demo never opens an external destination. */
export function nativeHostedCheckoutUrl(attempt: { mode: unknown; url?: unknown }): string | null {
  return attempt.mode === "demo" ? null : safeCheckoutUrl(attempt.url, attempt.mode);
}
