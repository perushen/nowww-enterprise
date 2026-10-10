import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
type Row = Record<string, unknown>;
const pickup = { address: "Synthetic reviewed door", lat: -30.2, lng: 30.8 };
let booking: Row, verified = true, moved = false, changeDuringCreate = false;
let creates = 0, retrieves = 0, expires = 0;
const session = () => ({ id: "session-pickup", url: "https://checkout.stripe.com/c/pay/synthetic", status: "open", payment_status: "unpaid", amount_total: 2000, currency: "zar", metadata: { bookingId: "booking", userId: "buyer" } });
const db = {
  booking: { findUnique: async () => structuredClone(booking), updateMany: async ({ data }: { data: Row }) => { Object.assign(booking, data); return { count: 1 }; } },
  vendor: { findUnique: async () => ({ userId: "merchant", pickupVerified: verified, proposalOnly: false, approvalStatus: "APPROVED" }) },
  user: { findUnique: async () => ({ address: { ...pickup, ...(moved ? { lat: -30.21 } : {}) } }) },
  $queryRaw: async () => [],
  bookingEvent: { create: async () => ({}) },
};
Object.assign(globalThis, { prisma: { ...db, $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db) }, stripe: { checkout: { sessions: {
  retrieve: async () => { retrieves++; return session(); },
  create: async () => { creates++; if (changeDuringCreate) verified = false; return session(); },
  expire: async () => { expires++; return {}; },
} } } });
Object.assign(process.env, { NODE_ENV: "test", NEXT_PUBLIC_APP_URL: "https://nowww.co.za", STRIPE_SECRET_KEY: "sk_test_synthetic" });
const { createStripeCheckout } = await import("../lib/payments");
beforeEach(() => {
  verified = true; moved = false; changeDuringCreate = false; creates = 0; retrieves = 0; expires = 0;
  booking = { id: "booking", userId: "buyer", vendorId: "merchant", vendor: { proposalOnly: false, approvalStatus: "APPROVED" }, fulfillment: "delivery", pickup, user: { email: "buyer@example.invalid" }, type: "GROCERY", status: "PENDING", paymentStatus: "UNPAID", totalCents: 2000, total: 20, creditAppliedCents: 0, currency: "zar", stripeSessionId: null, paymentProvider: null };
});
test("new Stripe delivery checkout refuses unverified or changed pickup before contacting provider", async () => {
  verified = false; await assert.rejects(createStripeCheckout("booking"), /needs verification/);
  verified = true; moved = true; await assert.rejects(createStripeCheckout("booking"), /changed/);
  assert.equal(creates, 0); assert.equal(retrieves, 0);
});
test("reviewed unchanged pickup allows exact checkout and persisted-session reuse", async () => {
  assert.equal((await createStripeCheckout("booking")).reused, false);
  assert.equal(booking.stripeSessionId, "session-pickup");
  assert.equal((await createStripeCheckout("booking")).reused, true);
  assert.equal(creates, 1); assert.equal(retrieves, 1);
  verified = false;
  await assert.rejects(createStripeCheckout("booking"), /needs verification/);
  assert.equal(retrieves, 1, "Stale delivery link is not even retrieved for reuse");
});
test("move during Stripe initialization expires the new session and retains its audit binding", async () => {
  changeDuringCreate = true;
  await assert.rejects(createStripeCheckout("booking"), /needs verification/);
  assert.equal(creates, 1); assert.equal(expires, 1);
  assert.equal(booking.stripeSessionId, "session-pickup");
  assert.equal(booking.paymentStatus, "PENDING", "Provider initialization is not payment proof");
});
test("collection does not acquire merchant delivery verification requirements", async () => {
  verified = false; booking.fulfillment = "collection";
  assert.equal((await createStripeCheckout("booking")).reused, false);
  assert.equal(creates, 1);
});
