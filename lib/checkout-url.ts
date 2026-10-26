/** Only the selected provider's HTTPS hosted checkout may receive navigation. */
export function safeCheckoutUrl(value: unknown, provider: unknown) {
  if (typeof value !== "string") throw new Error("Checkout did not return an address.");
  const url = new URL(value);
  const host = provider === "paystack" ? "checkout.paystack.com" : provider === "stripe" ? "checkout.stripe.com" : null;
  if (!host || url.protocol !== "https:" || url.hostname !== host || url.port || url.username || url.password) throw new Error("Unexpected checkout address. Continue from Orders.");
  return url.href;
}


/** x402 links must stay on the exact verified NOWWW origin and wallet path. */
export function safeX402CheckoutUrl(value: unknown, appOrigin: string, expectedBookingId?: string) {
  if (typeof value !== "string") throw new Error("Checkout did not return an address.");
  const url = new URL(value);
  const allowed = new URL(appOrigin);
  if (url.origin !== allowed.origin || !["http:", "https:"].includes(url.protocol) ||
      (url.protocol !== "https:" && !["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname)) ||
      !["/checkout/x402", "/checkout/x402/mainnet"].includes(url.pathname) ||
      url.searchParams.size !== 1 || !url.searchParams.get("bookingId") ||
      (expectedBookingId !== undefined && (
        !/^[a-zA-Z0-9_-]{1,100}$/.test(expectedBookingId) ||
        url.searchParams.get("bookingId") !== expectedBookingId
      )) ||
      url.username || url.password || url.hash ||
      [...url.searchParams.keys()].some(k => k !== "bookingId")) {
    throw new Error("Unexpected x402 checkout address. Continue from Orders.");
  }
  return url.href;
}
