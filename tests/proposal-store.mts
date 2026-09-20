import assert from "node:assert/strict";
import test from "node:test";

// Isolated: an in-memory database, no provider is reachable.
//
// A proposal storefront is a real business that has NOT agreed to supply
// anything. It exists so that business can be shown its own storefront. The
// whole flow must work — basket, order, dispatch — while being incapable of
// charging a card or putting money in the books. These assert exactly that.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
process.env.STRIPE_SECRET_KEY = "sk_test_stub";

type Row = Record<string, unknown>;

const CUSTOMER = "usr-p71mv4";

let vendors: Record<string, Row> = {};
let bookings: Record<string, Row> = {};
let ledgerWrites: Row[] = [];
let stripeSessions = 0;

const users: Record<string, Row> = {
  [CUSTOMER]: { id: CUSTOMER, email: "buyer-p71@test.invalid", name: "Buyer", phone: "+27829930003", role: "USER" },
};

Object.assign(globalThis, {
  prisma: {
    user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null },
    vendor: { findUnique: async ({ where }: { where: Row }) => vendors[String(where.id ?? "")] ?? null },
    booking: {
      findUnique: async ({ where, include }: { where: Row; include?: Row }) => {
        const booking = bookings[String(where.id ?? "")];
        if (!booking) return null;
        return include?.vendor ? { ...booking, vendor: vendors[String(booking.vendorId ?? "")] ?? null } : booking;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const b = bookings[String(where.id ?? "")];
        if (!b) return { count: 0 };
        Object.assign(b, data);
        return { count: 1 };
      },
    },
    ledgerEntry: {
      createMany: async ({ data }: { data: Row[] }) => { ledgerWrites.push(...data); return { count: data.length }; },
      findMany: async () => [],
    },
    bookingEvent: { create: async () => ({}), findFirst: async () => null },
    orderLine: { findMany: async () => [] },
    notification: { create: async () => ({}), findMany: async () => [] },
    pushDevice: { findMany: async () => [] },
  },
  stripe: {
    checkout: { sessions: { create: async () => { stripeSessions++; return { id: "cs_test", url: "https://stripe.invalid/pay" }; } } },
  },
});

const { resetRateLimits } = await import("../lib/rate-limit");
const checkout = await import("../app/api/checkout/route");
const payments = await import("../lib/payments");

function seed(proposalOnly: boolean) {
  vendors = {
    v1: { id: "v1", businessName: "FreshStop at Astron Umkomaas", proposalOnly, approvalStatus: "APPROVED" },
  };
  bookings = {
    b1: {
      id: "b1", userId: CUSTOMER, vendorId: "v1", type: "GROCERY", status: "PENDING",
      paymentStatus: "UNPAID", totalCents: 8700, total: 87, currency: "zar",
      dispatchReady: true, fulfillment: "delivery", aiAgentLog: {},
      // createStripeCheckout reads the buyer off the booking.
      user: users[CUSTOMER],
    },
  };
  ledgerWrites = [];
  stripeSessions = 0;
  resetRateLimits();
}

const req = (provider?: string) =>
  new Request("https://nowww.invalid/api/checkout", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": CUSTOMER },
    body: JSON.stringify({ bookingId: "b1", ...(provider ? { provider } : {}) }),
  });

test("a proposal storefront cannot open a card payment", async () => {
  seed(true);
  const res = await checkout.POST(req("stripe"));
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.mode, "proposal", "asking for stripe by name must not get stripe");
  assert.equal(stripeSessions, 0, "no provider session may be opened");
  assert.match(payload.notice, /has not agreed|no card has been charged/i);
});

test("the customer is told plainly that nothing will be delivered", async () => {
  seed(true);
  const payload = await (await checkout.POST(req())).json();
  assert.match(payload.notice, /nothing will be delivered/i);
  assert.match(payload.notice, /FreshStop at Astron Umkomaas/);
  assert.deepEqual(payload.available, [], "no payment provider is offered at all");
});

test("a proposal puts no money in the books", async () => {
  seed(true);
  await checkout.POST(req());
  assert.equal(bookings.b1.paymentStatus, "PAID", "the flow still completes for the demonstration");
  assert.equal(bookings.b1.paymentProvider, "proposal");
  assert.deepEqual(ledgerWrites, [], "nothing was earned, so nothing may be posted");
});

test("the order still reaches the merchant and opens dispatch", async () => {
  seed(true);
  await checkout.POST(req());
  // The point of the demonstration is that the merchant sees a real order.
  assert.equal(bookings.b1.merchantStatus, "PENDING");
  assert.ok(bookings.b1.dispatchOpenedAt, "a driver is offered the job");
});

test("proposal settlement is refused against a trading merchant", async () => {
  seed(false);
  // Guards the mode itself, not just the route: this is what skips the ledger.
  await assert.rejects(
    () => payments.markBookingPaid({ bookingId: "b1", mode: "proposal", provider: "proposal" }),
    /only available to a proposal merchant/i,
  );
  assert.equal(bookings.b1.paymentStatus, "UNPAID");
});

test("a trading merchant is unaffected and still reaches the provider", async () => {
  seed(false);
  const payload = await (await checkout.POST(req("stripe"))).json();
  assert.equal(payload.mode, "stripe");
  assert.equal(stripeSessions, 1, "a real merchant must still be able to take money");
});
