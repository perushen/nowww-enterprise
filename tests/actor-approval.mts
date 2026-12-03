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
    plate: "CA123456", vehicleMake: "Toyota", vehicleModel: "Corolla", vehicleYear: 2019, vehicleColour: "White",
    // Shaped as the route actually selects it: the approval queue reads what the
    // applicant declared at sign-up out of this blob.
    user: {
      name: "General", email: "driver@test.invalid", phone: "+27821111112",
      address: { city: "Durban", onboarding: { submittedAt: "2026-09-01T00:00:00.000Z", declarations: { documents: { id: true, license: true, registration: false, photo: false }, safety: true } } },
      // Note what the declarations above say and what these do not: this
      // applicant ticked two boxes and uploaded four files. The queue reports
      // both, and only the uploads decide whether an approval goes through.
      documents: [
        { id: "synthetic-id", kind: "id", uploadedAt: new Date() },
        { id: "synthetic-license", kind: "license", uploadedAt: new Date() },
        { id: "synthetic-registration", kind: "registration", uploadedAt: new Date() },
        { id: "synthetic-photo", kind: "photo", uploadedAt: new Date() },
      ],
    },
  };
  vendorRow = {
    id: "store", userId: "merchant", businessName: "Store", approvalStatus: "SUBMITTED",
    user: {
      name: "Merchant", email: "merchant@test.invalid", phone: "+27821111113",
      address: { city: "Durban", onboarding: { submittedAt: "2026-09-01T00:00:00.000Z", declarations: { documents: { cipc: true, id: true, bank: false } } } },
      documents: [
        { kind: "cipc", uploadedAt: new Date() },
        { kind: "id", uploadedAt: new Date() },
        { kind: "bank", uploadedAt: new Date() },
      ],
    },
  };
  bookingRow = {
    id: "order", userId: "customer", type: "GROCERY", status: "PENDING", paymentStatus: "PAID",
    dispatchReady: true, driverId: null, fulfillment: "delivery", vendorId: "store",
    merchantStatus: "PENDING", pickup, total: 120, aiAgentLog: { testMode: true },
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
      findUniqueOrThrow: async () => structuredClone(driverRow),
      // Returns the row: the approval queue reads it, and the dispatch tests
      // below assert on the recorded `where` rather than on emptiness.
      findMany: async ({ where }: { where: Row }) => { driverQueryWhere = where; return [structuredClone(driverRow)]; },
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
      count: async ({where}:{where:Row}) => bookingRow.driverId===where.driverId&&["ASSIGNED","IN_PROGRESS","ARRIVED"].includes(String(bookingRow.status))?1:0,
      updateMany: async () => ({ count: 1 }),
    },
    product: { findMany: async ({ where }: { where: Row }) => { productWhere = where; return []; } },
    substitutionOffer:{findMany:async()=>[]},
    partialAdjustment:{findMany:async()=>[]},
    notification: {
      upsert:async ({create}:{create:Row})=>{notifications.push(create);return create;},
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
    // Expiry eligibility reads the same private upload records after the driver
    // lock. Notification writes now share that transaction; no device is live.
    onboardingDocument: { findMany: async ({where}: {where: Row}) => where.userId === driverRow.userId ? ((driverRow.user as Row)?.documents ?? []) : [] },
    pushDevice: { findMany: async () => [] },
  },
});

// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [] },
});
// This isolated adapter models a transaction boundary. PostgreSQL locking is
// verified separately by the disposable-database onboarding/dispatch suites.
const actorDb=(globalThis as unknown as {prisma:Record<string,unknown>}).prisma;
actorDb.$queryRaw=async()=>[];
actorDb.$transaction=async <T,>(work:(tx:typeof actorDb)=>Promise<T>)=>{
 const before=structuredClone({driverRow,vendorRow,bookingRow,driverUpdates,vendorUpdates,notifications});
 try{return await work(actorDb);}catch(error){({driverRow,vendorRow,bookingRow,driverUpdates,vendorUpdates,notifications}=before);throw error;}
};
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

test("an active assignment prevents changing the approved car even if availability says online", async () => {
  reset();
  Object.assign(driverRow,{approvalStatus:"APPROVED",status:"ONLINE"});
  Object.assign(bookingRow,{driverId:"general",status:"ASSIGNED"});
  const before=structuredClone(driverRow);
  const response=await driverMe.PATCH(req("driver",{rideProduct:"xl",vehicle:"Different car"},"PATCH"));
  assert.equal(response.status,400);
  assert.deepEqual(driverRow,before,"Failed configuration must roll back without changing the approved car");
  assert.deepEqual(driverUpdates,[],"The transaction's no-op driver lock is rolled back too");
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

test("a pilot proposal store cannot ready an order, so no General is offered one", async () => {
  reset();
  Object.assign(vendorRow, { approvalStatus: "APPROVED", proposalOnly: true });
  for (const action of ["prepare", "ready"]) {
    const res = await ack.POST(req("merchant", { bookingId: "order", action }));
    assert.equal(res.status, 403, `a proposal store could ${action} an order`);
    assert.match((await res.json()).error, /pilot store/);
  }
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

test("an operator is shown what the applicant declared, and told it is only a declaration", async () => {
  // Before this, the queue selected a name, a phone number and a vehicle string.
  // Somebody was clicking Approve on a driver who would carry passengers with no
  // evidence of any kind in front of them.
  reset();
  const body = (await (await approvals.GET(req("operator"))).json()) as {
    drivers: Array<{ plate?: string | null; declarations: { items: Array<{ id: string; declared: boolean }>; missingRequired: string[] } ; user: Record<string, unknown> }>;
    declarationNotice: string;
  };
  const driver = body.drivers[0];

  const declared = Object.fromEntries(driver.declarations.items.map((i) => [i.id, i.declared]));
  assert.equal(declared.id, true, "a ticked item did not come through");
  assert.equal(declared.license, true);
  assert.equal(declared.registration, false, "an unticked item was reported as declared");
  assert.deepEqual(driver.declarations.missingRequired, ["Vehicle registration (disc)", "Profile photo"]);

  // The registration, as a value rather than buried in prose.
  assert.equal(driver.plate, "CA123456");

  // And the screen cannot render ticks without the sentence that says what they are.
  assert.match(body.declarationNotice, /no document has been uploaded, seen or checked/i);
});

test("the raw profile blob never leaves the server", async () => {
  // `address` accumulates over time and is not the queue's business. Only the
  // three contact fields and the reduced declarations go out.
  reset();
  const raw = await (await approvals.GET(req("operator"))).text();
  assert.ok(!raw.includes("profileCompletedAt"), "the address blob was serialised into the response");
  const body = JSON.parse(raw) as { drivers: Array<{ user: Record<string, unknown> }> };
  assert.deepEqual(Object.keys(body.drivers[0].user).sort(), ["email", "name", "phone"]);
});

test("an applicant with an unexpected profile shape still appears in the queue", async () => {
  // One odd row must not take the queue down for everyone behind it.
  reset();
  driverRow.user = { name: "General", email: "d@test.invalid", phone: "+27821111112", address: "not an object" };
  const res = await approvals.GET(req("operator"));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { drivers: Array<{ declarations: { items: Array<{ declared: boolean }> } }> };
  assert.ok(body.drivers[0].declarations.items.every((i) => i.declared === false));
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

/**
 * A tick and a file are not the same evidence.
 *
 * readDeclarations reports what the applicant said about themselves.
 * readUploads reports what they actually sent. The queue carries both, and the
 * two must never be readable as one number, because approving a driver to carry
 * passengers on the strength of a tick is the thing this whole path exists to
 * stop.
 */
const { readUploads, UPLOAD_NOTICE } = await import("../lib/onboarding-uploads");

test("an applicant who uploaded nothing has every required item missing", () => {
  const uploads = readUploads([], "DRIVER");
  assert.equal(uploads.requiredUploaded, 0);
  assert.equal(uploads.requiredTotal, 4);
  assert.deepEqual(uploads.missingRequired.length, 4);
  assert.ok(uploads.items.every((i) => !i.uploaded));
});

test("a null relation is an empty checklist, not a crash", () => {
  for (const input of [null, undefined, "nonsense" as unknown as null]) {
    const uploads = readUploads(input as null, "MERCHANT");
    assert.equal(uploads.requiredUploaded, 0);
    assert.equal(uploads.requiredTotal, 3);
  }
});

test("the newest upload of a kind is the one reported", () => {
  const older = new Date("2026-01-01T00:00:00.000Z");
  const newer = new Date("2026-02-01T00:00:00.000Z");
  const uploads = readUploads(
    [
      { kind: "id", uploadedAt: older },
      { kind: "id", uploadedAt: newer },
      { kind: "license", uploadedAt: older },
    ],
    "DRIVER",
  );
  assert.equal(uploads.items.find((i) => i.id === "id")?.uploadedAt, newer.toISOString());
  assert.equal(uploads.requiredUploaded, 2);
  assert.deepEqual(uploads.missingRequired.sort(), ["Profile photo", "Vehicle registration (disc)"]);
});

test("a kind this checklist does not ask for is ignored rather than counted", () => {
  const uploads = readUploads([{ kind: "cipc", uploadedAt: new Date() }], "DRIVER");
  assert.equal(uploads.requiredUploaded, 0);
});

test("an unreadable date does not become an upload", () => {
  const uploads = readUploads([{ kind: "id", uploadedAt: "not a date" }], "DRIVER");
  assert.equal(uploads.items.find((i) => i.id === "id")?.uploaded, false);
});

test("the optional item never counts towards the required total", () => {
  const driver = readUploads([{ kind: "pdp", uploadedAt: new Date() }], "DRIVER");
  assert.equal(driver.requiredUploaded, 0);
  assert.equal(driver.items.find((i) => i.id === "pdp")?.uploaded, true);
});

test("the notice names the registers nobody has checked", () => {
  assert.match(UPLOAD_NOTICE, /Home Affairs/);
  assert.match(UPLOAD_NOTICE, /NaTIS/);
  assert.match(UPLOAD_NOTICE, /CIPC/);
});

/**
 * An approval needs the documents, or a reason it went ahead without them.
 *
 * Without this gate the upload path is decorative: an operator could still click
 * Approve on an applicant who had sent nothing, which is the exact state the
 * uploads were built to end. It is a gate rather than a wall because real
 * drivers and stores signed up before uploads existed, and refusing to approve
 * any of them until they re-onboard would break a working pilot on the day it
 * deploys. What it must never be is silent.
 */
const { OVERRIDE_PREFIX, MIN_OVERRIDE_REASON } = await import("../lib/onboarding-approval-gate");

test("an applicant who uploaded nothing is not approved, and is told what is missing", async () => {
  reset();
  (driverRow.user as Row).documents = [];
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "approve" }));
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.requiresOverride, true);
  assert.deepEqual(body.missingRequired.sort(), ["Profile photo", "SA ID or passport", "Valid driving licence", "Vehicle registration (disc)"]);
  assert.equal(driverRow.approvalStatus, "SUBMITTED", "nothing may be approved");
  assert.deepEqual(driverUpdates, []);
});

test("one missing document is still a missing document", async () => {
  reset();
  (driverRow.user as Row).documents = [
    { kind: "id", uploadedAt: new Date() },
    { kind: "license", uploadedAt: new Date() },
    { kind: "registration", uploadedAt: new Date() },
  ];
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "approve" }));
  assert.equal(res.status, 409);
  assert.deepEqual((await res.json()).missingRequired, ["Profile photo"]);
  assert.equal(driverRow.approvalStatus, "SUBMITTED");
});

test("the optional document is not required to approve", async () => {
  reset();
  // The PDP is optional, and an applicant who has not got one must not be stuck.
  assert.ok(!(driverRow.user as { documents: Row[] }).documents.some((d) => d.kind === "pdp"));
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "approve" }));
  assert.equal(res.status, 200);
  assert.equal(driverRow.approvalStatus, "APPROVED");
});

test("an override without a reason is refused, and says what it needs", async () => {
  reset();
  (driverRow.user as Row).documents = [];
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "approve", override: true, note: "ok" }));
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.requiresOverride, false, "the operator already asked; it is the reason that is missing");
  assert.equal(body.minReasonLength, MIN_OVERRIDE_REASON);
  assert.equal(driverRow.approvalStatus, "SUBMITTED");
});

test("an override with a reason goes through and is impossible to miss afterwards", async () => {
  reset();
  (driverRow.user as Row).documents = [];
  const res = await approvals.POST(req("operator", {
    actor: "DRIVER", id: "general", action: "approve", override: true,
    note: "Pilot driver from March, documents held on file at the Durban office",
  }));
  assert.equal(res.status, 200);
  assert.equal(driverRow.approvalStatus, "APPROVED");
  // There is no separate audit table for approvals, so the note is the trail.
  const stored = String(driverRow.approvalNote);
  assert.ok(stored.startsWith(OVERRIDE_PREFIX), stored);
  assert.match(stored, /SA ID or passport/, "the note names what was missing");
  assert.match(stored, /Durban office/, "the note keeps the operator's reason");
});

test("a merchant is gated on the merchant checklist", async () => {
  reset();
  (vendorRow.user as Row).documents = [{ kind: "cipc", uploadedAt: new Date() }];
  const res = await approvals.POST(req("operator", { actor: "MERCHANT", id: "store", action: "approve" }));
  assert.equal(res.status, 409);
  assert.deepEqual((await res.json()).missingRequired.sort(), ["Business bank account", "Owner SA ID"]);
  assert.equal(vendorRow.approvalStatus, "SUBMITTED");
});

test("lifting a suspension does not demand a fresh upload", async () => {
  reset();
  // Reinstating restores an approval already made on whatever evidence existed
  // then. Demanding documents to lift a suspension would make suspension a
  // harsher act than it is meant to be.
  Object.assign(driverRow, { approvalStatus: "SUSPENDED", status: "OFFLINE" });
  (driverRow.user as Row).documents = [];
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "reinstate" }));
  assert.equal(res.status, 200);
  assert.equal(driverRow.approvalStatus, "APPROVED");
});

test("rejecting and suspending are never blocked by missing documents", async () => {
  reset();
  (driverRow.user as Row).documents = [];
  const rejected = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "reject", note: "No documents after three weeks" }));
  assert.equal(rejected.status, 200);
  assert.equal(driverRow.approvalStatus, "REJECTED");
  assert.equal(driverRow.approvalNote, "No documents after three weeks");
});

test("a missing uploads relation is treated as nothing uploaded, not as unknown", async () => {
  reset();
  // Failing open here would mean a query change silently disabling the gate.
  delete (driverRow.user as Row).documents;
  const res = await approvals.POST(req("operator", { actor: "DRIVER", id: "general", action: "approve" }));
  assert.equal(res.status, 409);
  assert.equal(driverRow.approvalStatus, "SUBMITTED");
});
