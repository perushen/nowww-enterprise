/** Routing facts belong to the attempt, never to the current deployment default. */
export type CheckoutProvider = "stripe" | "paystack" | "demo" | "x402" | "x402-mainnet";
export type PaymentOwnership = {
  paymentProvider?: string | null;
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  paystackAttempt?: { id: string } | null;
};

export class PaymentRoutingError extends Error {
  constructor() {
    super("This payment needs reconciliation. Check Orders or contact support before paying again.");
    this.name = "PaymentRoutingError";
  }
}

/** A reserved provider is authoritative even if initialization lost its reply. */
export function ownedPaymentProvider(booking: PaymentOwnership): CheckoutProvider | null {
  const declared = booking.paymentProvider;
  if (declared != null && declared !== "stripe" && declared !== "paystack" && declared !== "demo" && declared !== "x402" && declared !== "x402-mainnet") throw new PaymentRoutingError();
  const stripe = Boolean(booking.stripeSessionId || booking.stripePaymentIntentId);
  const paystack = Boolean(booking.paystackAttempt);
  // A charge handle without its checkout cannot safely open a replacement.
  if (booking.stripePaymentIntentId && !booking.stripeSessionId || stripe && paystack || stripe && declared != null && declared !== "stripe" || paystack && declared != null && declared !== "paystack") throw new PaymentRoutingError();
  return declared ?? (stripe ? "stripe" : paystack ? "paystack" : null);
}

/** Missing legacy credentials never permit a new provider to take over. */
export function checkoutProviders(
  booking: PaymentOwnership,
  newProviders: readonly CheckoutProvider[],
  configured: Record<Exclude<CheckoutProvider, "x402" | "x402-mainnet">, boolean> & { x402?: boolean; "x402-mainnet"?: boolean },
): CheckoutProvider[] {
  const owner = ownedPaymentProvider(booking);
  return owner ? configured[owner] ? [owner] : [] : [...newProviders];
}

export function selectCheckoutProvider(
  booking: PaymentOwnership,
  requested: string,
  available: readonly CheckoutProvider[],
): CheckoutProvider {
  const owner = ownedPaymentProvider(booking);
  if (owner) return owner;
  if (requested === "auto" && available.length) return available[0];
  if (available.some(provider => provider === requested)) return requested as CheckoutProvider;
  throw new Error("Payment provider unavailable");
}
