/** Only the selected provider's HTTPS hosted checkout may receive navigation. */
export function safeCheckoutUrl(value: unknown, provider: unknown) {
  if (typeof value !== "string") throw new Error("Checkout did not return an address.");
  const url = new URL(value);
  const host = provider === "paystack" ? "checkout.paystack.com" : provider === "stripe" ? "checkout.stripe.com" : null;
  if (!host || url.protocol !== "https:" || url.hostname !== host || url.port || url.username || url.password) throw new Error("Unexpected checkout address. Continue from Orders.");
  return url.href;
}
