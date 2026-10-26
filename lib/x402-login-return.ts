/**
 * Browser checkout may be opened by the native app without web cookies.
 * Only a same-origin app path is allowed as the post-auth destination.
 * Never insert an arbitrary user-supplied "next" URI into sign-in.
 */
export function x402LoginRedirectForOrder(bookingId: string, network: "mainnet" | "testnet"): string {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(bookingId)) return "/auth/sign-in";
  const checkout = network === "mainnet" ? "/checkout/x402/mainnet" : "/checkout/x402";
  const returnTo = checkout + "?bookingId=" + encodeURIComponent(bookingId);
  return "/auth/sign-in?next=" + encodeURIComponent(returnTo);
}
