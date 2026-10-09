import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database. Two of every actor, and every route driven by the
// wrong one of the pair.
//
// The individual suites each prove their own handler. This one exists because
// isolation is a property of the system rather than of any single route: it is
// the check that would catch a new endpoint shipped without an ownership test.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const point = { address: "Store", lat: -29.85, lng: 31.02 };

const users: Record<string, Row> = {
  customerA: { id: "customerA", email: "a@test.invalid", name: "Customer A", phone: "+27821111101", role: "USER" },
  customerB: { id: "customerB", email: "b@test.invalid", name: "Customer B", phone: "+27821111102", role: "USER" },
  merchantA: { id: "merchantA", email: "ma@test.invalid", name: "Merchant A", phone: "+27821111103", role: "VENDOR" },
  merchantB: { id: "merchantB", email: "mb@test.invalid", name: "Merchant B", phone: "+27821111104", role: "VENDOR" },
  driverA: { id: "driverA", email: "da@test.invalid", name: "General A", phone: "+27821111105", role: "DRIVER" },
  driverB: { id: "driverB", email: "db@test.invalid", name: "General B", phone: "+27821111106", role: "DRIVER" },
};

let vendors: Row[];
let drivers: Row[];
let products: Row[];
let bookings: Row[];
let productUpdates: Row[];
let merchantEvents: Row[];
let notificationRows: Row[];

function reset() {
  vendors = [
    { id: "storeA", userId: "merchantA", businessName: "Store A", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false },
    { id: "storeB", userId: "merchantB", businessName: "Store B", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false },
  ];
  drivers = ["A", "B"].map((s) => ({
    id: `general${s}`, userId: `driver${s}`, vehicle: `Car ${s}`, rideProduct: "go",
    status: "ONLINE", approvalStatus: "APPROVED",
    currentLat: point.lat, currentLng: point.lng,
    locationUpdatedAt: new Date(), locationAccuracy: 10,
    user: { name: `General ${s}` },
  }));
  products = [
    { id: "prodA", vendorId: "storeA", name: "A item", price: 100, category: "Grocery", available: true },
    { id: "prodB", vendorId: "storeB", name: "B item", price: 100, category: "Grocery", available: true },
  ];
  bookings = [
    {
      id: "orderA", userId: "customerA", type: "GROCERY", status: "ASSIGNED", paymentStatus: "PAID",
      vendorId: "storeA", driverId: "generalA", fulfillment: "delivery", merchantStatus: "PENDING",
      dispatchReady: true, pickup: point, dropoff: point, total: 120, totalCents: 12000, currency: "zar",
      otpCode: "111111", pickupCode: "222222", otpAttempts: 0, otpVerified: false, pickupVerified: false,
      lifecycleUpdatedAt: new Date(Date.now() - 120000), aiAgentLog: null,
    },
  ];
  productUpdates = [];
  merchantEvents = [];
  notificationRows = [];
}
reset();

const booking = () => bookings[0];

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "bookings") return true;
    if (key === "vendor") {
      const owner=vendors.find(v=>v.id===row.vendorId);
      return Boolean(owner&&matches(owner,value as Row));
    }
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      if ("not" in op) return row[key] !== op.not;
      if ("lt" in op) return Number(row[key]) < Number(op.lt);
      if ("lte" in op) return (row[key] as Date) <= (op.lte as Date);
      if ("gte" in op) return (row[key] as Date) >= (op.gte as Date);
      return true;
    }
    if (value instanceof Date) return (row[key] as Date)?.getTime() === value.getTime();
    return row[key] === value;
  });
}

const db = {
  user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null },
  vendor: {
    findUnique: async ({ where }: { where: Row }) =>
      vendors.find((v) => (where.id ? v.id === where.id : v.userId === where.userId)) ?? null,
    findMany: async ({ where }: { where?: Row }) => vendors.filter((v) => !where || matches(v, where)),
  },
  driver: {
    findUnique: async ({ where }: { where: Row }) =>
      drivers.find((d) => (where.id ? d.id === where.id : d.userId === where.userId)) ?? null,
    findMany: async () => structuredClone(drivers),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = drivers.filter((d) => matches(d, where));
      hit.forEach((d) => Object.assign(d, data));
      return { count: hit.length };
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = drivers.find((d) => d.id === where.id)!;
      Object.assign(row, data);
      return row;
    },
  },
  product: {
    findMany: async ({ where }: { where?: Row }) => products.filter((p) => !where || matches(p, where)),
    findFirst: async ({ where }: { where: Row }) => products.find((p) => matches(p, where)) ?? null,
    create: async ({ data }: { data: Row }) => { products.push({ id: `p${products.length}`, ...data }); return data; },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = products.filter((p) => matches(p, where));
      hit.forEach((p) => { Object.assign(p, data); productUpdates.push({ id: p.id, ...data }); });
      return { count: hit.length };
    },
  },
  booking: {
    findUnique: async ({ where }: { where: Row }) => {
      const row = bookings.find((b) => b.id === where.id);
      if (!row) return null;
      return structuredClone({
        ...row,
        orderLines: [],
        user: users[String(row.userId)],
        vendor: vendors.find((v) => v.id === row.vendorId) ?? null,
        driver: drivers.find((d) => d.id === row.driverId) ?? null,
      });
    },
    findUniqueOrThrow: async () => structuredClone(booking()),
    findMany: async ({ where }: { where?: Row }) =>
      bookings.filter((b) => !where || matches(b, where)).map((b) => structuredClone(b)),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = bookings.filter((b) => matches(b, where));
      hit.forEach((b) => Object.assign(b, data));
      return { count: hit.length };
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = bookings.find((b) => b.id === where.id)!;
      Object.assign(row, data);
      return row;
    },
  },
  bookingEvent: { create: async ({data}:{data:Row}) => {merchantEvents.push(structuredClone(data));return data;}, findFirst: async () => null },
  ledgerEntry: { createMany: async () => ({ count: 0 }), findMany: async () => [] },
  dispatchOffer: { findMany: async () => [], createMany: async () => ({ count: 0 }), updateMany: async () => ({ count: 0 }) },
  pushDevice: { findMany: async () => [] },
  notificationDelivery: { createMany: async () => ({ count: 0 }) },
  notification: {
    create: async ({ data }: { data: Row }) => {const row={id:`notification-${notificationRows.length}`, ...data};notificationRows.push(row);return row;},
    createMany: async ({ data }: { data: Row[] }) => ({ count: data.length }),
  },
  $queryRaw: async () => [{count:1,windowEnd:new Date(Date.now()+60000)}],
};

Object.assign(globalThis, {
  prisma: { ...db, $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => {
    const before=structuredClone({vendors,drivers,products,bookings,productUpdates,merchantEvents,notificationRows});
    try{return await fn(db);}catch(error){({vendors,drivers,products,bookings,productUpdates,merchantEvents,notificationRows}=before);throw error;}
  } },
});

const bookingDetail = await import("../app/api/bookings/[id]/route");
const cancel = await import("../app/api/bookings/[id]/cancel/route");
const otp = await import("../app/api/bookings/[id]/otp/route");
const vendorProducts = await import("../app/api/vendors/products/route");
const vendorAck = await import("../app/api/vendors/orders/ack/route");
const driverJobs = await import("../app/api/drivers/jobs/route");
const tracking = await import("../app/api/drivers/live/route");
const customerBookings = await import("../app/api/customer/bookings/route");
const adminUsers = await import("../app/api/users/route");
const adminApprovals = await import("../app/api/admin/approvals/route");
const adminOperations = await import("../app/api/admin/operations/route");

const req = (actor: string | undefined, body?: Row, url = "https://nowww.invalid/api/test", method = body ? "POST" : "GET") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const ctx = { params: Promise.resolve({ id: "orderA" }) };

test("a customer cannot read another customer's order", async () => {
  reset();
  assert.equal((await bookingDetail.GET(req("customerA"), ctx)).status, 200);
  // 404 rather than 403: a 403 would confirm the order exists.
  assert.equal((await bookingDetail.GET(req("customerB"), ctx)).status, 404);
});

test("a customer cannot cancel or reissue codes on another customer's order", async () => {
  reset();
  assert.equal((await cancel.POST(req("customerB", {}), ctx)).status, 404);
  assert.equal(booking().status, "ASSIGNED");
  assert.equal((await otp.POST(req("customerB", { action: "resend" }), ctx)).status, 404);
});

test("a customer only ever lists their own orders", async () => {
  reset();
  const mine = await (await customerBookings.GET(req("customerA"))).json();
  assert.equal(mine.bookings.length, 1);
  const theirs = await (await customerBookings.GET(req("customerB"))).json();
  assert.equal(theirs.bookings.length, 0);
});

test("a merchant cannot act on another merchant's order", async () => {
  reset();
  const foreign = await vendorAck.POST(req("merchantB", { bookingId: "orderA" }));
  assert.equal(foreign.status, 404);
  assert.equal(booking().merchantStatus, "PENDING");

  const own = await vendorAck.POST(req("merchantA", { bookingId: "orderA" }));
  assert.equal(own.status, 200);
  assert.equal(booking().merchantStatus, "PREPARING");
});

test("a merchant cannot edit another merchant's catalogue", async () => {
  reset();
  const foreign = await vendorProducts.PATCH(
    req("merchantB", { id: "prodA", name: "Hijacked", price: 1, category: "Grocery", available: true }, "https://nowww.invalid/api/vendors/products", "PATCH"),
  );
  assert.equal(foreign.status, 404);
  assert.equal(products.find((p) => p.id === "prodA")!.name, "A item");
  assert.deepEqual(productUpdates, []);
});

test("a merchant only ever lists their own catalogue", async () => {
  reset();
  const a = await (await vendorProducts.GET(req("merchantA"))).json();
  assert.deepEqual(a.products.map((p: Row) => p.id), ["prodA"]);
  const b = await (await vendorProducts.GET(req("merchantB"))).json();
  assert.deepEqual(b.products.map((p: Row) => p.id), ["prodB"]);
});

test("a General cannot act on another General's job", async () => {
  reset();
  const foreign = await driverJobs.POST(req("driverB", { bookingId: "orderA", action: "start", otp: "222222" }));
  assert.equal(foreign.status, 403);
  assert.equal(booking().status, "ASSIGNED");
  assert.equal(booking().pickupVerified, false);
});

test("a General cannot release or complete a job that is not theirs", async () => {
  reset();
  assert.equal((await driverJobs.POST(req("driverB", { bookingId: "orderA", action: "cancel" }))).status, 403);
  assert.equal((await driverJobs.POST(req("driverB", { bookingId: "orderA", action: "complete", otp: "111111" }))).status, 403);
  assert.equal(booking().driverId, "generalA");
});

test("the assigned General never receives the handover codes", async () => {
  reset();
  const payload = await (await bookingDetail.GET(req("driverA"), ctx)).json();
  assert.equal(payload.booking.otpCode, undefined);
  assert.equal(payload.booking.pickupCode, undefined);
});

test("nobody can read telemetry for an order they are not part of", async () => {
  reset();
  const url = "https://nowww.invalid/api/drivers/live?bookingId=orderA";
  assert.equal((await tracking.GET(req("customerA", undefined, url))).status, 200);
  assert.equal((await tracking.GET(req("driverA", undefined, url))).status, 200);
  // Not the customer, not the assigned General, not an operator.
  assert.equal((await tracking.GET(req("customerB", undefined, url))).status, 404);
  assert.equal((await tracking.GET(req("driverB", undefined, url))).status, 404);
  assert.equal((await tracking.GET(req("merchantB", undefined, url))).status, 404);
});

test("tracking without an order reference discloses nothing", async () => {
  reset();
  const payload = await (await tracking.GET(req("customerB"))).json();
  assert.deepEqual(payload.drivers, []);
  assert.equal(payload.booking, null);
});

test("no ordinary actor can reach an operator surface", async () => {
  reset();
  for (const actor of ["customerA", "merchantA", "driverA"]) {
    assert.equal((await adminUsers.GET(req(actor))).status, 401, `${actor} listed users`);
    assert.equal((await adminApprovals.GET(req(actor))).status, 401, `${actor} read approvals`);
    assert.equal((await adminOperations.GET(req(actor))).status, 401, `${actor} read live ops`);
  }
});

test("a merchant cannot approve itself", async () => {
  reset();
  vendors[0].approvalStatus = "SUBMITTED";
  const res = await adminApprovals.POST(req("merchantA", { actor: "MERCHANT", id: "storeA", action: "approve" }));
  assert.equal(res.status, 401);
  assert.equal(vendors[0].approvalStatus, "SUBMITTED");
});

test("a General cannot approve or unsuspend themselves", async () => {
  reset();
  drivers[0].approvalStatus = "SUSPENDED";
  const res = await adminApprovals.POST(req("driverA", { actor: "DRIVER", id: "generalA", action: "reinstate" }));
  assert.equal(res.status, 401);
  assert.equal(drivers[0].approvalStatus, "SUSPENDED");
});

test("a role claimed in a header is not a role", async () => {
  reset();
  // The demo header names an account; it never carries a role. Elevation has to
  // come from the stored record, which says VENDOR.
  const forged = new Request("https://nowww.invalid/api/users", {
    headers: { "x-nowww-user-id": "merchantA", "x-nowww-role": "ADMIN", "x-nowww-email": "ops@test.invalid" },
  });
  assert.equal((await adminUsers.GET(forged)).status, 401);
});

test("an unapproved General cannot take work, whoever they are", async () => {
  reset();
  drivers[1].approvalStatus = "SUBMITTED";
  bookings.push({ ...booking(), id: "orderOpen", status: "PENDING", driverId: null, merchantStatus: "READY" });
  const res = await driverJobs.POST(req("driverB", { bookingId: "orderOpen", action: "accept" }));
  assert.equal(res.status, 403);
  assert.equal(drivers[1].status, "ONLINE", "an unapproved General is never reserved");
});

test("a suspended merchant cannot fulfil, even on its own order", async () => {
  reset();
  vendors[0].approvalStatus = "SUSPENDED";
  const res = await vendorAck.POST(req("merchantA", { bookingId: "orderA" }));
  assert.equal(res.status, 403);
  assert.equal(booking().merchantStatus, "PENDING");
});

test("every one of these routes refuses an anonymous caller", async () => {
  reset();
  const anonymous = [
    bookingDetail.GET(req(undefined), ctx),
    cancel.POST(req(undefined, {}), ctx),
    otp.POST(req(undefined, { action: "resend" }), ctx),
    vendorProducts.GET(req(undefined)),
    vendorAck.POST(req(undefined, { bookingId: "orderA" })),
    driverJobs.GET(req(undefined)),
    driverJobs.POST(req(undefined, { bookingId: "orderA", action: "accept" })),
    tracking.GET(req(undefined)),
    customerBookings.GET(req(undefined)),
    adminUsers.GET(req(undefined)),
    adminApprovals.GET(req(undefined)),
    adminOperations.GET(req(undefined)),
  ];
  for (const res of await Promise.all(anonymous)) {
    assert.equal(res.status, 401, `expected 401, got ${res.status}`);
  }
});
