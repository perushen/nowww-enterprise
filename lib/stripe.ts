import Stripe from "stripe";

let stripe: Stripe | null = null;

/**
 * Test seam, mirroring the one lib/prisma.ts already uses.
 *
 * Isolated suites replace the client so refunds and sessions can be exercised
 * without a network call or a real key. Nothing in the application sets this.
 */
const globalForStripe = globalThis as unknown as { stripe?: Stripe };

export function getStripe() {
  if (globalForStripe.stripe) return globalForStripe.stripe;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY is not configured");
  }
  if (!stripe) {
    stripe = new Stripe(key);
  }
  return stripe;
}
