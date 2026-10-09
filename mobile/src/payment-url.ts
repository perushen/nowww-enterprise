import { API_BASE } from "./api-base";

/** Never navigate to an address supplied by an unexpected checkout response. */
export function paymentUrl(value: string, provider: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port) throw new Error("Unexpected checkout address. Continue from Orders.");
  if (provider === "yoco" && url.origin === new URL(API_BASE).origin && /^\/pay\/yoco\/[A-Za-z0-9_-]{32}$/.test(url.pathname) && !url.search && !url.hash) return url.href;
  const host = provider === "stripe" ? "checkout.stripe.com" : provider === "paystack" ? "checkout.paystack.com" : null;
  if (url.hostname !== host) throw new Error("Unexpected checkout address. Continue from Orders.");
  return url.href;
}
