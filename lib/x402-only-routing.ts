import { ownedPaymentProvider, type PaymentOwnership } from "./payment-provider-routing";
export type X402Choice = "x402" | "x402-mainnet";
export type X402Eligibility = PaymentOwnership & {status?: string | null; paymentStatus?: string | null; aiAgentLog?: unknown};
export type X402State = {available: X402Choice[]; provider: string; providerLocked: boolean; mode: "test" | "live" | "unavailable" | "legacy"; x402Available: boolean; x402Owned: boolean};
export function isX402TestOrder(booking: Pick<X402Eligibility, "aiAgentLog">): boolean {
  const log = booking.aiAgentLog;
  return Boolean(log && typeof log === "object" && !Array.isArray(log) && (log as {testMode?: unknown}).testMode === true);
}
/** New checkouts permit only x402; legacy provider ownership is durable for support. */
export function x402CheckoutState(booking: X402Eligibility, configured: {testnet: boolean; mainnet: boolean}): X402State {
  const owner = ownedPaymentProvider(booking);
  const legacy = owner === "stripe" || owner === "paystack" || owner === "demo";
  const testOrder = isX402TestOrder(booking);
  const provider = owner ?? (testOrder ? "x402" : "x402-mainnet");
  const closed = ["PAID", "REFUNDED"].includes(booking.paymentStatus ?? "") || ["CANCELLED", "COMPLETED"].includes(booking.status ?? "");
  const available: X402Choice[] = closed || legacy ? [] :
    owner === "x402" ? (configured.testnet ? ["x402"] : []) :
    owner === "x402-mainnet" ? (configured.mainnet ? ["x402-mainnet"] : []) :
    testOrder ? (configured.testnet ? ["x402"] : []) :
    configured.mainnet ? ["x402-mainnet"] : [];
  const mode: X402State["mode"] = legacy ? "legacy" : provider === "x402" ? "test" : available.includes("x402-mainnet") ? "live" : "unavailable";
  return {available, provider, providerLocked: owner !== null, mode, x402Available: available.includes("x402"), x402Owned: owner === "x402"};
}
