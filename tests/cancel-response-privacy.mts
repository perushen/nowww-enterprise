import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "VERCEL_ENV", "ADMIN_EMAILS"]) delete process.env[key];

const customer = { id: "cancel-privacy-owner", email: "owner@example.invalid", name: "Owner", phone: "synthetic-owner", role: "USER", supabaseId: null };
const booking = {
  id: "cancel-privacy-booking", userId: customer.id, type: "GROCERY", status: "CANCELLED", paymentStatus: "UNPAID",
  fulfillment: "delivery", vendorId: "cancel-privacy-store", driverId: null, merchantStatus: "AWAITING_PAYMENT", creditAppliedCents: 0,
  total: 20, totalCents: 2000, currency: "zar", otpCode: "111111", pickupCode: "222222",
  stripeSessionId: "private-session", stripePaymentIntentId: "private-intent", ozowTransactionId: "private-transaction", ozowReference: "private-reference",
  aiAgentLog: {
    source: "noah-commerce", totalCents: 2000, testMode: true,
    stripeCheckout: { sessionId: "nested-private-session", claimId: "nested-private-claim", userId: customer.id },
    refund: { providerInternalDetails: "synthetic-private-provider-metadata" },
    internalOperatorNote: "synthetic-private-operator-note",
  },
};
const emptyModel = new Proxy({}, { get: (_target, method) => async () => method === "findMany" ? [] : method === "updateMany" || method === "createMany" ? { count: 0 } : null });
Object.assign(globalThis, { prisma: new Proxy({
  user: { findUnique: async () => customer },
  booking: { findUnique: async () => booking },
  $queryRaw: async () => [{ count: 1, windowEnd: new Date(Date.now() + 60_000) }],
}, { get: (target, key) => key in target ? target[key as keyof typeof target] : emptyModel }) });
const { POST } = await import("../app/api/bookings/[id]/cancel/route");

test("owner cancellation retry returns no internal booking log or nested provider handles", async () => {
  const response = await POST(new Request("https://nowww.invalid/api/bookings/cancel-privacy-booking/cancel", { method: "POST", headers: { "x-nowww-user-id": customer.id } }), { params: Promise.resolve({ id: booking.id }) });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const result = (await response.json()).booking;
  assert.equal(result.id, booking.id);
  assert.equal(result.status, "CANCELLED");
  assert.equal(result.pickupCode, undefined);
  assert.equal(result.stripeSessionId, undefined);
  const serialized = JSON.stringify(result);
  for (const secret of ["nested-private-session", "nested-private-claim", "synthetic-private-provider-metadata", "synthetic-private-operator-note"]) assert.ok(!serialized.includes(secret), `Cancellation disclosed ${secret}`);
});
