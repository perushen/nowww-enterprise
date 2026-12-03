import assert from "node:assert/strict";
import test from "node:test";

/**
 * Pre-pilot security audit: what each person is handed, measured on the
 * response rather than on the screen that happens to draw it.
 *
 * Isolated: no database. The Prisma double honours `select` and `include` the
 * way Prisma does (a select returns exactly the named fields, an include every
 * scalar plus the named relations), so a route passes only on what it actually
 * asked the database for.
 *
 * Found by probing the rehearsal stack with each role's bearer token:
 *   - GET /api/customer/bookings sent every column: handover and pickup codes,
 *     payment references, and the phone of every General who delivered.
 *   - GET /api/bookings and /api/bookings/[id] kept showing a General's live
 *     coordinates on every finished order, for as long as they kept driving.
 *   - The General kept the customer's number, door and route on finished jobs,
 *     and /api/drivers/earnings listed every past customer's exact address.
 *   - GET /api/vendors/me listed the pickup code of every past order.
 *   - PATCH /api/notifications with a non-string id was a 500.
 *   - POST /api/agent/tools printed a raw database error, arguments and all.
 *   - The anonymous GET /api/vendors/catalog named each store's owner.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const CUSTOMER_PHONE = "+27821112222";
const GENERAL_PHONE = "+27823334444";
const HOME = { address: "12 Seaview Road, Umkomaas, KwaZulu-Natal, 4170", lat: -30.204, lng: 30.801 };
const STORE = { address: "Copper Chimney, 2 Reynolds Street, Umkomaas, 4170", lat: -30.2065, lng: 30.7987 };
const GENERAL_AT = { lat: -30.1111, lng: 30.6666 };

const users: Record<string, Row> = {
  customer: { id: "customer", email: "thandi@example.test", name: "Thandi Customer", phone: CUSTOMER_PHONE, role: "USER", supabaseId: null },
  general: { id: "general", email: "sizwe@example.test", name: "Sizwe General", phone: GENERAL_PHONE, role: "DRIVER", supabaseId: null },
  merchant: { id: "merchant", email: "owner@example.test", name: "Store Owner", phone: "+27825556666", role: "VENDOR", supabaseId: null },
  operator: { id: "operator", email: "operator@example.test", name: "Operator", phone: "+27827778888", role: "ADMIN", supabaseId: null },
};

const driverRow: Row = {
  id: "drv", userId: "general", vehicle: "Toyota Corolla", status: "ONLINE", rideProduct: "go",
  currentLat: GENERAL_AT.lat, currentLng: GENERAL_AT.lng, locationUpdatedAt: new Date(), locationAccuracy: 10,
  approvalStatus: "APPROVED", approvalNote: null,
  user: users.general,
};

function order(id: string, status: string, extra: Row = {}): Row {
  return {
    id, userId: "customer", type: "GROCERY", status, createdAt: new Date(), lifecycleUpdatedAt: new Date(),
    paymentStatus: "PAID", paymentProvider: "stripe", fulfillment: "delivery", vendorId: "store", merchantStatus: "READY",
    pickupVerified: status !== "PENDING", paidAt: new Date(), dispatchReady: true,
    pickup: STORE, dropoff: HOME, total: 540, totalCents: 54000, currency: "zar", creditAppliedCents: 0,
    otpCode: "908172", pickupCode: "736251", otpVerified: status === "COMPLETED", otpAttempts: 0,
    stripeSessionId: "cs_test_secret", stripePaymentIntentId: "pi_test_secret", ozowTransactionId: "oz_txn", ozowReference: "oz_ref",
    aiAgentLog: { items: [{ name: "Milk", quantity: 1 }], route: { geometry: { coordinates: [[30.79, -30.2]] } } },
    driverId: "drv",
    user: users.customer,
    driver: driverRow,
    orderLines: [{ lineTotalCents: 50000 }],
    vendor: { userId: "merchant", businessName: "Copper Chimney", user: { address: STORE } },
    ...extra,
  };
}

let bookings: Row[] = [];

const RELATIONS = new Set(["user", "driver", "vendor", "orderLines"]);
function project(row: Row, spec: { select?: Row; include?: Row } | undefined): Row {
  if (!spec || (!spec.select && !spec.include)) {
    const out: Row = {};
    for (const [k, v] of Object.entries(row)) if (!RELATIONS.has(k)) out[k] = structuredClone(v);
    return out;
  }
  const out: Row = {};
  if (!spec.select) for (const [k, v] of Object.entries(row)) if (!RELATIONS.has(k)) out[k] = structuredClone(v);
  for (const [field, nested] of Object.entries({ ...(spec.select ?? {}), ...(spec.include ?? {}) })) {
    if (!nested || field === "_count") continue;
    const value = row[field];
    if (RELATIONS.has(field)) {
      const sub = nested === true ? undefined : (nested as { select?: Row; include?: Row });
      out[field] = value == null ? null
        : Array.isArray(value) ? value.map((v) => project(v as Row, sub))
          : project(value as Row, sub);
    } else if (nested === true) out[field] = structuredClone(value);
  }
  return out;
}

function matches(row: Row, where: Row | undefined) {
  if (!where) return true;
  for (const key of ["userId", "vendorId", "driverId", "id"]) {
    if (typeof where[key] === "string" && row[key] !== where[key]) return false;
  }
  return true;
}

const notificationCalls: Row[] = [];
const earningsCohorts: Row[]=[];
let earningsPageLimit:number|undefined;
const PII_ERROR = `Invalid \`prisma.product.findMany()\` invocation: { where: { name: "${CUSTOMER_PHONE}", note: "thandi@example.test" } } Can't reach database server at db.internal:5432`;

const specific: Record<string, Row> = {
  user: { findUnique: async ({ where }: { where: Row }) => users[where.id as string] ?? null },
  booking: {
    findUnique: async ({ where, select, include }: { where: Row; select?: Row; include?: Row }) => {
      const row = bookings.find((b) => b.id === where.id);
      return row ? project(row, { select, include }) : null;
    },
    findMany: async ({ where, select, include, take }: { where?: Row; select?: Row; include?: Row; take?:number }) => {
      if(where?.driverId&&where.status==="COMPLETED")earningsPageLimit=take;
      return bookings.filter((b) => matches(b, where)).slice(0,take).map((b) => project(b, { select, include }));
    },
    count: async ({where}:{where:Row}) => {if(where.driverId){earningsCohorts.push(where);return 101;}return 0;},
    aggregate: async () => ({ _sum: { total: 0 } }),
  },
  driver: { findUnique: async ({ where }: { where: Row }) => (where.userId === "general" ? { ...driverRow } : null) },
  vendor: {
    findUnique: async ({ where }: { where: Row }) =>
      where.userId === "merchant" || where.id === "store"
        ? { id: "store", userId: "merchant", businessName: "Copper Chimney", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false, user: { name: "Store Owner", email: "owner@example.test", phone: "+27825556666", address: STORE }, products: [], _count: { products: 0 } }
        : null,
    // The public catalogue: one approved store, whose owner is a private person.
    findMany: async ({ include }: { include?: Row }) => [{
      id: "store", businessName: "Copper Chimney", services: ["GROCERY"], proposalOnly: false, featured: false,
      logoUrl: null, logoOnDark: false,
      user: project({ name: "Priya Owner", email: "owner@example.test", phone: "+27825556666", address: { ...STORE, city: "Umkomaas" } }, include?.user as Row),
      products: [], _count: { products: 0 },
    }],
  },
  product: { findMany: async () => { throw new Error(PII_ERROR); } },
  ledgerEntry: { findMany: async () => [], aggregate:async ({where}:{where:Row})=>{earningsCohorts.push(where.booking as Row);return {_sum:{amountCents:where.driverId?-80800:101000}};} },
  notification: {
    findFirst: async (args: Row) => { notificationCalls.push(args); return null; },
    update: async (args: Row) => { notificationCalls.push(args); return null; },
  },
};
const harmless = new Proxy({}, { get: () => async () => null });
Object.assign(globalThis, { prisma: new Proxy(specific, { get: (t, k: string) => (k in t ? t[k] : harmless) }) });

const detail = await import("../app/api/bookings/[id]/route");
const list = await import("../app/api/bookings/route");
const customerList = await import("../app/api/customer/bookings/route");
const earnings = await import("../app/api/drivers/earnings/route");
const vendorMe = await import("../app/api/vendors/me/route");
const notifications = await import("../app/api/notifications/route");
const agentTools = await import("../app/api/agent/tools/route");
const catalogue = await import("../app/api/vendors/catalog/route");

const as = (user: string | null, url = "https://nowww.invalid/api/test", init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { "content-type": "application/json", ...(user ? { "x-nowww-user-id": user } : {}) } });

async function readDetail(user: string, id: string) {
  const res = await detail.GET(as(user), { params: Promise.resolve({ id }) });
  assert.equal(res.status, 200);
  return (await res.json()).booking as Row;
}

const has = (value: unknown, needle: string) => JSON.stringify(value).includes(needle);

test("the customer's order list carries no codes, payment references or a General's phone", async () => {
  bookings = [order("done", "COMPLETED"), order("live", "ASSIGNED")];
  const res = await customerList.GET(as("customer"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.bookings.length, 2);
  for (const secret of ["908172", "736251", "cs_test_secret", "pi_test_secret", "oz_ref", GENERAL_PHONE]) {
    assert.equal(has(body, secret), false, `the customer list sent ${secret}`);
  }
  // Still the order list the screen draws.
  assert.equal(body.bookings[0].status, "COMPLETED");
  assert.equal(body.bookings[0].total, 540);
});

test("a finished order no longer shows where its General is now", async () => {
  bookings = [order("done", "COMPLETED"), order("cancelled", "CANCELLED")];
  for (const id of ["done", "cancelled"]) {
    const seen = await readDetail("customer", id);
    const driver = seen.driver as Row;
    assert.equal(driver.vehicle, "Toyota Corolla");
    assert.equal(driver.currentLat, undefined, `${id}: General's latitude still sent`);
    assert.equal(driver.currentLng, undefined, `${id}: General's longitude still sent`);
    assert.equal(driver.status, undefined, `${id}: General's live availability still sent`);
    assert.equal(has(seen, String(GENERAL_AT.lat)), false);
  }
});

test("while the General is on the job the customer still sees them", async () => {
  bookings = [order("live", "IN_PROGRESS")];
  const seen = await readDetail("customer", "live");
  assert.equal((seen.driver as Row).currentLat, GENERAL_AT.lat);
  assert.equal(seen.otpCode, "908172", "the customer lost their own handover code");
});

test("the customer's order view does not carry the payment provider's references; the operator's does", async () => {
  bookings = [order("live", "ASSIGNED")];
  const mine = await readDetail("customer", "live");
  for (const secret of ["cs_test_secret", "pi_test_secret", "oz_txn", "oz_ref"]) assert.equal(has(mine, secret), false, secret);
  const operator = await readDetail("operator", "live");
  assert.equal(operator.stripePaymentIntentId, "pi_test_secret");
});

test("the customer's /api/bookings list stops locating a General after the order ends", async () => {
  bookings = [order("done", "COMPLETED"), order("live", "ARRIVED")];
  const res = await list.GET(as("customer", "https://nowww.invalid/api/bookings?take=10"));
  const body = await res.json();
  assert.equal(body.scope, "self");
  const byId = Object.fromEntries((body.bookings as Row[]).map((b) => [b.id, b]));
  assert.equal((byId.done.driver as Row).currentLat, undefined);
  assert.equal((byId.done.driver as Row).vehicle, "Toyota Corolla");
  assert.equal((byId.live.driver as Row).currentLat, GENERAL_AT.lat);
  for (const secret of ["cs_test_secret", "pi_test_secret", "oz_ref", "908172", "736251"]) assert.equal(has(body, secret), false, secret);
});

test("a General sees an assigned door while customer contact remains private in every stage", async () => {
  bookings = [order("live", "ARRIVED")];
  const live = await readDetail("general", "live");
  assert.equal((live.user as Row).phone, null);
  assert.equal(has(live,CUSTOMER_PHONE),false,"An active assignment does not authorize disclosing the customer login phone");
  assert.equal((live.dropoff as Row).address, HOME.address);

  for (const status of ["COMPLETED", "CANCELLED"]) {
    bookings = [order("past", status)];
    const past = await readDetail("general", "past");
    assert.equal((past.user as Row).name, "Thandi Customer");
    for (const secret of [CUSTOMER_PHONE, "12 Seaview Road", String(HOME.lat), "geometry"]) {
      assert.equal(has(past, secret), false, `${status}: the General still reads ${secret}`);
    }
    assert.equal((past.dropoff as Row).address, "Umkomaas");
    assert.equal((past.pickup as Row).address, STORE.address, "the store's own address is not personal");
  }
});

test("a General's earnings history names areas, not customers' addresses", async () => {
  bookings = [order("done", "COMPLETED")];
  earningsCohorts.length=0;earningsPageLimit=undefined;
  const res = await earnings.GET(as("general"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.recent.length, 1);
  assert.equal(earningsPageLimit,20,"History is bounded separately from metrics");
  assert.deepEqual(body.earnings.week,{trips:101,gross:1010,net:808},"A one-row history page cannot replace full-cohort earnings");
  assert.equal(earningsCohorts.length,9);
  for(const where of earningsCohorts){assert.equal(where.driverId,"drv");assert.equal(where.status,"COMPLETED");assert.equal(where.paymentStatus,"PAID");assert.equal("take" in where,false);const time=where.lifecycleUpdatedAt as {gte:Date;lte:Date};assert.ok(time.gte instanceof Date);assert.ok(time.lte instanceof Date);assert.ok(time.gte<=time.lte);}
  assert.equal(has(body.recent, "12 Seaview Road"), false);
  assert.equal(has(body.recent, String(HOME.lat)), false);
  assert.equal(body.recent[0].dropoff.address, "Umkomaas");
});

test("a store lists only the pickup codes still waiting at its counter", async () => {
  bookings = [
    order("waiting", "PENDING", { pickupCode: "111222", pickupVerified: false }),
    order("collected", "IN_PROGRESS", { pickupCode: "333444", pickupVerified: true }),
    order("done", "COMPLETED", { pickupCode: "555666" }),
    order("cancelled", "CANCELLED", { pickupCode: "777888", pickupVerified: false }),
  ];
  const res = await vendorMe.GET(as("merchant"));
  assert.equal(res.status, 200);
  const body = await res.json();
  const byId = Object.fromEntries((body.recentDemand as Row[]).map((b) => [b.id, b]));
  assert.equal(byId.waiting.pickupCode, "111222");
  for (const id of ["collected", "done", "cancelled"]) assert.equal(byId[id].pickupCode, null, id);
  // And still never the customer's door.
  assert.equal(has(body, "12 Seaview Road"), false);
});

test("a malformed notification id is a 400, not a 500, and never reaches the database", async () => {
  notificationCalls.length = 0;
  for (const id of [{ not: "x" }, 7, ["a"]]) {
    const res = await notifications.PATCH(as("customer", "https://nowww.invalid/api/notifications", { method: "PATCH", body: JSON.stringify({ id }) }));
    assert.equal(res.status, 400, JSON.stringify(id));
  }
  assert.equal(notificationCalls.length, 0);
});

test("a failing agent tool logs no raw database error or personal details", async () => {
  const lines: string[] = [];
  const original = { error: console.error, log: console.log, warn: console.warn };
  const capture = (...args: unknown[]) => { lines.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(" ")); };
  console.error = capture; console.log = capture; console.warn = capture;
  let res: Response;
  try {
    res = await agentTools.POST(as(null, "https://nowww.invalid/api/agent/tools", {
      method: "POST", body: JSON.stringify({ tool: "search_catalogue", args: { query: "milk bread" } }),
    }));
  } finally {
    Object.assign(console, original);
  }
  assert.equal(res.status, 500);
  const text = lines.join("\n");
  assert.ok(lines.length > 0, "the failure was not logged at all");
  for (const secret of [CUSTOMER_PHONE, "thandi@example.test"]) {
    assert.equal(text.includes(secret), false, `the log carried ${secret}`);
  }
  assert.equal(has(await res.json(), CUSTOMER_PHONE), false);
});

test("the public catalogue names the store, not the private person who owns it", async () => {
  const res = await catalogue.GET(as(null, "https://nowww.invalid/api/vendors/catalog"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.merchants[0].businessName, "Copper Chimney");
  assert.equal(body.merchants[0].city, "Umkomaas");
  for (const secret of ["Priya Owner", "owner@example.test", "+27825556666"]) assert.equal(has(body, secret), false, secret);
});
