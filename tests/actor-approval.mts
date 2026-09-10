import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database, no provider. Proves that an account cannot trade or be
// dispatched until an operator approves it, and loses that standing when the
// thing it was approved for changes.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
const pickup = { address: "Store", lat: -29.85, lng: 31.02 };

const users: Record<string, Row> = {
  customer: { id: "customer", email: "customer@test.invalid", name: "Customer", phone: "+27821111111", role: "USER" },
  driver: { id: "driver", email: "driver@test.invalid", name: "General", phone: "+27821111112", role: "DRIVER" },
  merchant: { id: "merchant", email: "merchant@test.invalid", name: "Merchant", phone: "+27821111113", role: "VENDOR" },
  operator: { id: "operator", email: "ops@test.invalid", name: "Operator", phone: "+27821111114", role: "ADMIN" },
};

let driverRow: Row;
let vendorRow: Row;
let bookingRow: Row;
let driverUpdates: Row[];
let vendorUpdates: Row[];
let notifications: Row[];
let productWhere: Row | null;
let driverQueryWhere: Row | null;

function reset() {
  driverRow = {
    id: "general", userId: "driver", vehicle: "Toyota Corolla", rideProduct: "go",
    status: "OFFLINE", approvalStatus: "SUBMITTED",
    currentLat: pickup.lat, currentLng: pickup.lng,
    locationUpdatedAt: new Date(), locationAccuracy: 10,
    user: { name: "General" },
  };
  vendorRow = { id: "store", userId: "merchant", businessName: "Store", approvalStatus: "SUBMITTED" };
  bookingRow = {
    id: "order", userId: "customer", type: "GROCERY", status: "PENDING", paymentStatus: "PAID",
    dispatchReady: true, driverId: null, fulfillment: "delivery", vendorId: "store",
    merchantStatus: "PENDING", pickup, total: 120, aiAgentLog: null,
  };
  driverUpdates = []; vendorUpdates = []; notifications = [];
  productWhere = null; driverQueryWhere = null;
}
reset();

Object.assign(globalThis, {
  prisma: {
    user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null },
    driver: {
      findUnique: async () => structuredClone(driverRow),
      findMany: async ({ where }: { where: Row }) => { driverQueryWhere = where; return []; },
      updateMany: async ({ data }: { data: Row }) => { driverUpdates.push(data); Object.assign(driverRow, data); return { count: 1 }; },
      update: async ({ data }: { data: Row }) => { driverUpdates.push(data); Object.assign(driverRow, data); return driverRow; },
      count: async () => 1,
    },
    vendor: {
      findUnique: async () => structuredClone(vendorRow),
      findMany: async () => [structuredClone(vendorRow)],
      update: async ({ data }: { data: Row }) => { vendorUpdates.push(data); Object.assign(vendorRow, data); return vendorRow; },
      count: async () => 1,
    },
    booking: {
      findUnique: async () => structuredClone(bookingRow),
      findMany: async () => [],
      updateMany: async () => ({ count: 1 }),
    },
    product: { findMany: async ({ where }: { where: Row }) => { productWhere = where; return []; } },
    notification: {
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
  },
});

// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [] },
});
const jobs = await import("../app/api/drivers/jobs/route");
const driverMe = await import("../app/api/drivers/me/route");
const ack = await import("../app/api/vendors/orders/ack/route");
const approvals = await import("../app/api/admin/approvals/route");
const { notifyOnlineDrivers } = await import("../lib/notifications");
const { commerceCatalogue } = await import("../lib/agent-commerce");

const req = (actor: string, body?: Row, method = body ? "POST" : "GET") =>
  new Request("https://nowww.invalid/api/test", {
    method,
    headers: { "content-type": "application/json", "x-nowww-user-id": actor },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

test("an unapproved General receives no jobs and is told why", async () => {
  reset();
  driverRow.status = "ONLINE";
  const payload = await (await jobs.GET(req("driver"))).json();
  assert.deepEqual(payload.jobs, []);
  assert.match(payload.reason, /awaiting NOWWW approval/);

  driverRow.approvalStatus = "SUSPENDED";
  const suspended = await (await jobs.GET(req("driver"))).json();
  assert.match(suspended.reason, /suspended/);
});

test("an unapproved General cannot claim a paid job", async () => {
  reset();
  driverRow.status = "ONLINE";
  const denied = await jobs.POST(req("driver", { bookingId: "order", action: "accept" }));
  assert.equal(denied.status, 403);
  assert.equal(driverRow.status, "ONLINE", "the driver must not be reserved");
  assert.deepEqual(driverUpdates, []);
});

test("an unapproved or suspended General cannot go online", async () => {
  reset();
  const pending = await driverMe.PATCH(req("driver", { status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, accuracy: 10 }, "PATCH"));
  assert.equal(pending.status, 400);
  assert.match((await pending.json()).error, /awaiting NOWWW approval/);

  driverRow.approvalStatus = "SUSPENDED";
  const suspended = await driverMe.PATCH(req("driver", { status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, accuracy: 10 }, "PATCH"));
  assert.equal(suspended.status, 400);
  assert.match((await suspended.json()).error, /suspended/);
  assert.deepEqual(driverUpdates, []);
});

test("an approved General may go online", async () => {
  reset();
  driverRow.approvalStatus = "APPROVED";
  const res = await driverMe.PATCH(req("driver", { status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, accuracy: 10 }, "PATCH"));
  assert.equal(res.status, 200);
  assert.equal(driverRow.status, "ONLINE");
});

test("changing the approved vehicle returns the General to review and offline", async () => {
  reset();
  Object.assign(driverRow, { approvalStatus: "APPROVED", status: "ONLINE" });
  const res = await driverMe.PATCH(req("driver", { rideProduct: "xl" }, "PATCH"));
  assert.equal(res.status, 200);
  assert.equal(driverRow.approvalStatus, "SUBMITTED");
  assert.equal(driverRow.status, "OFFLINE");
  assert.equal(driverRow.approvedById, null);
});

test("an unchanged vehicle keeps approval", async () => {
  reset();
  Object.assign(driverRow, { approvalStatus: "APPROVED", status: "ONLINE" });
  await driverMe.PATCH(req("driver", { rideProduct: "go", vehicle: "Toyota Corolla" }, "PATCH"));
  assert.equal(driverRow.approvalStatus, "APPROVED");
  assert.equal(driverRow.status, "ONLINE");
});

test("an unapproved merchant cannot act on its own paid order", async () => {
  reset();
  const res = await ack.POST(req("merchant", { bookingId: "order", action: "prepare" }));
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /not approved/);
});

test("dispatch and catalogue queries filter on approval", async () => {
  reset();
  await notifyOnlineDrivers({ bookingId: "order", type: "GROCERY", total: 120 });
  assert.equal((driverQueryWhere as Row | null)?.approvalStatus, "APPROVED");

  await commerceCatalogue();
  assert.deepEqual((productWhere as Row | null)?.vendor, { approvalStatus: "APPROVED" });
});

test("the approval queue is closed to applicants and open to operators", async () => {
  reset();
  assert.equal((await approvals.GET(req("driver"))).status, 401);
  assert.equal((await approvals.POST(req("merchant", { actor: "MERCHANT", id: "store", action: "approve" }))).status, 401);
  assert.equal(vendorRow.approvalStatus, "SUBMITTED");
  assert.equal((await approvals.GET(req("operator"))).status, 200);
});

test("an operator approves, and a rejection requires a reason", async () => {
  reset();
  const noReason = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "reject" }));
  assert.equal(noReason.status, 400);
  assert.equal(driverRow.approvalStatus, "SUBMITTED");

  const approved = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "approve" }));
  assert.equal(approved.status, 200);
  assert.equal(driverRow.approvalStatus, "APPROVED");
  assert.equal(notifications.at(-1)?.type, "DRIVER_APPROVED");
});

test("suspension removes an idle General from dispatch immediately", async () => {
  reset();
  Object.assign(driverRow, { approvalStatus: "APPROVED", status: "ONLINE" });
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "suspend", note: "Licence expired" }));
  assert.equal(res.status, 200);
  assert.equal(driverRow.approvalStatus, "SUSPENDED");
  assert.equal(driverRow.status, "OFFLINE");
});

test("a General mid-job is not yanked offline, the operator is told", async () => {
  reset();
  Object.assign(driverRow, { approvalStatus: "APPROVED", status: "BUSY" });
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "suspend", note: "Reported incident" }));
  const payload = await res.json();
  assert.equal(payload.stillOnJob, true);
  assert.equal(driverRow.status, "BUSY");
  assert.equal(driverRow.approvalStatus, "SUSPENDED");
});
