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
const MERCHANT = "synthetic-proposal-test-owner";
const PICKUP = { address: "Synthetic reviewed shop door", lat: -30.2, lng: 30.8 };
const pickupLocks: string[] = [];

let vendors: Record<string, Row> = {};
let bookings: Record<string, Row> = {};
let ledgerWrites: Row[] = [];
let stripeSessions = 0;

const users: Record<string, Row> = {
  [CUSTOMER]: { id: CUSTOMER, email: "buyer-p71@test.invalid", name: "Buyer", phone: "+27829930003", role: "USER" },
  [MERCHANT]: { id: MERCHANT, email: "merchant@test.invalid", name: "Synthetic merchant", phone: "+27829930004", role: "VENDOR", address: PICKUP },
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
const db = (globalThis as unknown as { prisma: Row }).prisma;
db.$queryRaw = async (query: TemplateStringsArray | { strings: string[] }) => {
  const sql = (Array.isArray(query) ? query : (query as { strings: string[] }).strings).join("?");
  if (sql.includes("RateLimitCounter")) return [{ count: 1, windowEnd: new Date(Date.now() + 60000) }];
  assert.match(sql, /(?:Vendor|User).*FOR SHARE/);
  pickupLocks.push(sql);
  return [];
};
db.$transaction = async (fn: (tx: Row) => Promise<unknown>) => fn(db);

const { resetRateLimits } = await import("../lib/rate-limit");
const checkout = await import("../app/api/checkout/route");
const payments = await import("../lib/payments");

function seed(proposalOnly: boolean) {
  vendors = {
    v1: { id: "v1", userId: MERCHANT, businessName: "FreshStop at Astron Umkomaas", proposalOnly, approvalStatus: "APPROVED", pickupVerified: true },
  };
  bookings = {
    b1: {
      id: "b1", userId: CUSTOMER, vendorId: "v1", type: "GROCERY", status: "PENDING",
      paymentStatus: "UNPAID", totalCents: 8700, total: 87, currency: "zar",
      dispatchReady: true, fulfillment: "delivery", aiAgentLog: {},
      pickup: PICKUP,
      // createStripeCheckout reads the buyer off the booking.
      user: users[CUSTOMER],
    },
  };
  ledgerWrites = [];
  stripeSessions = 0;
  pickupLocks.length = 0;
  resetRateLimits();
}

const req = (provider?: string) =>
  new Request("https://nowww.invalid/api/checkout", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": CUSTOMER },
    body: JSON.stringify({ bookingId: "b1", ...(provider ? { provider } : {}) }),
  });

test("a proposal storefront cannot open a card payment, whatever provider is asked for", async () => {
  for (const provider of ["stripe", "paystack", undefined]) {
    seed(true);
    const res = await checkout.POST(req(provider));
    assert.equal(res.status, 409, `asking for ${provider ?? "nothing"} opened something`);
    assert.equal(stripeSessions, 0, "no provider session may be opened");
    assert.match((await res.json()).error, /pilot proposal\. Ordering isn't available yet/);
  }
});

test("a proposal order is never marked paid, and never reaches dispatch", async () => {
  seed(true);
  await checkout.POST(req());
  // It used to be "settled" as a demonstration: marked paid with no money
  // taken, the store told a customer had paid, and real Generals offered the
  // job. During a live pilot that sends a driver for an order nobody made.
  assert.equal(bookings.b1.paymentStatus, "UNPAID");
  assert.equal(bookings.b1.dispatchOpenedAt ?? null, null, "a driver was offered a job nobody paid for");
  assert.deepEqual(ledgerWrites, [], "nothing was earned, so nothing may be posted");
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
  const response = await checkout.POST(req("stripe"));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.mode, "stripe");
  assert.equal(stripeSessions, 1, "a real merchant must still be able to take money");
  assert.ok(pickupLocks.some(sql => /Vendor.*FOR SHARE/.test(sql)));
  assert.ok(pickupLocks.some(sql => /User.*FOR SHARE/.test(sql)));
});
test("an approved trading merchant with an unverified delivery pin cannot open a payment", async () => {
  seed(false);
  vendors.v1.pickupVerified = false;
  const response = await checkout.POST(req("stripe"));
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /pickup point needs verification/);
  assert.equal(stripeSessions, 0);
  assert.equal(bookings.b1.paymentStatus, "UNPAID");
});

