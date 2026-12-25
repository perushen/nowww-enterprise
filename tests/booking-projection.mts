import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database. One booking, read by the two people entitled to read
// it, checking what each is handed rather than what the screen happens to draw.
//
// A booking joins a customer to a General. Each of them needs a little of the
// other to complete a handover, and neither is entitled to the rest: not the
// operator's private note about a General, and not the customer's email.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const customer = {
  id: "customer", email: "customer@test.invalid", name: "Customer",
  phone: "+27821111101", role: "USER",
};

const driverUser = {
  id: "driverUser", email: "general@test.invalid", name: "General",
  phone: "+27821111102", role: "DRIVER",
};

const driverRow = {
  id: "general", userId: "driverUser", vehicle: "Hatchback", status: "BUSY",
  currentLat: -29.85, currentLng: 31.02, locationUpdatedAt: new Date(),
  locationAccuracy: 10, rideProduct: "go",
  // Operator-only fields. A customer must never read an operator's note about
  // the person at their door, and neither may the General read it here.
  approvalStatus: "APPROVED",
  approvalNote: "Reinstated after a conduct warning in August",
  approvalUpdatedAt: new Date(),
  approvedById: "operator",
};

const bookingRow = {
  id: "booking", userId: "customer", type: "GROCERY", status: "ASSIGNED",
  paymentStatus: "PAID", driverId: "general", vendorId: null,
  fulfillment: "delivery", pickup: null, dropoff: null,
  total: 120, totalCents: 12000, currency: "zar",
  otpCode: "111111", pickupCode: "222222", otpVerified: false,
};

/**
 * Apply a Prisma query's projection the way Prisma does.
 *
 * `select` returns exactly the named fields; `include` returns every scalar
 * plus the named relations. The difference is the whole point of this suite, so
 * the double has to honour it instead of returning everything regardless.
 */
const RELATIONS = new Set(["user", "driver", "vendor"]);

function project(row: Row, spec: Row | undefined): Row {
  if (!spec) return structuredClone(row);
  const select = spec.select as Row | undefined;
  const include = spec.include as Row | undefined;
  const out: Row = {};
  if (!select) {
    // include: every scalar the row has, and no relation unless it was named.
    for (const [field, value] of Object.entries(row)) {
      if (!RELATIONS.has(field)) out[field] = structuredClone(value);
    }
  }
  for (const [field, nested] of Object.entries({ ...(select ?? {}), ...(include ?? {}) })) {
    if (!nested) continue;
    const value = row[field];
    if (RELATIONS.has(field)) {
      out[field] = value == null
        ? null
        : project(value as Row, nested === true ? undefined : (nested as Row));
    } else if (nested === true) {
      out[field] = structuredClone(value);
    }
  }
  return out;
}

const graph: Row = {
  ...bookingRow,
  user: customer,
  driver: { ...driverRow, user: driverUser },
};

Object.assign(globalThis, {
  prisma: {
    user: {
      findUnique: async ({ where }: { where: Row }) =>
        [customer, driverUser].find((u) => u.id === where.id) ?? null,
    },
    paymentEvent:{findMany:async()=>[]},
    booking: {
      findUnique: async ({ where, include, select }: { where: Row; include?: Row; select?: Row }) => {
        if (where.id !== bookingRow.id) return null;
        return project(graph, { include, select });
      },
    },
  },
});

const detail = await import("../app/api/bookings/[id]/route");

const ctx = { params: Promise.resolve({ id: "booking" }) };
const read = async (actor: string) => {
  const response = await detail.GET(
    new Request("https://nowww.invalid/api/bookings/booking", { headers: { "x-nowww-user-id": actor } }),
    ctx,
  );
  assert.equal(response.status, 200);
  const { booking } = await response.json();
  return booking;
};

test("the customer sees the General they need, not the operator's file on them", async () => {
  const booking = await read("customer");
  assert.equal(booking.driver.vehicle, "Hatchback");
  assert.equal(booking.driver.user.name, "General");

  assert.equal(booking.driver.approvalNote, undefined);
  assert.equal(booking.driver.approvalStatus, undefined);
  assert.equal(booking.driver.approvedById, undefined);
  // Nor the account behind them: an id a customer cannot act on is an id a
  // customer has no reason to hold.
  assert.equal(booking.driver.userId, undefined);
  assert.ok(!JSON.stringify(booking).includes("conduct warning"));

  // A General's own contact details are not the customer's to hold either: the
  // two of them talk through NOWWW, not through each other's numbers.
  assert.equal(booking.driver.user.phone, undefined);
  assert.equal(booking.driver.user.email, undefined);
  assert.ok(!JSON.stringify(booking).includes(driverUser.phone));
});

test("the customer still sees their own handover codes and contact details", async () => {
  const booking = await read("customer");
  assert.equal(booking.otpCode, "111111");
  assert.equal(booking.user.phone, customer.phone);
});

test("the assigned General gets a handover contact, not the customer's identity", async () => {
  const booking = await read("driverUser");
  assert.equal(booking.user.name, "Customer");
  assert.equal(booking.user.phone, customer.phone);

  // An email address is a login, reusable anywhere. A delivery never needs it.
  assert.equal(booking.user.email, undefined);
  assert.ok(!JSON.stringify(booking).includes(customer.email));

  // And the codes still belong to the customer until they are handed over.
  assert.equal(booking.otpCode, undefined);
  assert.equal(booking.pickupCode, undefined);
});
