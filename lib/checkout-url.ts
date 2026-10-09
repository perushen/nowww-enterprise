/** Only the selected provider's HTTPS hosted checkout may receive navigation. */
export function safeCheckoutUrl(value: unknown, provider: unknown) {
  if (typeof value !== "string") throw new Error("Checkout did not return an address.");
  const url = new URL(value);
  // Yoco needs a real forwarding document on the verified merchant domain,
  // especially from WhatsApp/native apps. Only our opaque /pay/yoco path is
  // accepted there; webhook/user input cannot supply a destination parameter.
  if (provider === "yoco" && /^\/pay\/yoco\/[A-Za-z0-9_-]{32}$/.test(url.pathname) && !url.search && !url.hash) {
    const configured = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "https://nowww.co.za");
    if (url.protocol === "https:" && url.origin === new URL(configured).origin && !url.username && !url.password) return url.href;
  }
  const host = provider === "yoco" ? "c.yoco.com" : provider === "paystack" ? "checkout.paystack.com" : provider === "stripe" ? "checkout.stripe.com" : null;
  if (!host || url.protocol !== "https:" || url.hostname !== host || url.port || url.username || url.password) throw new Error("Unexpected checkout address. Continue from Orders.");
  return url.href;
}
