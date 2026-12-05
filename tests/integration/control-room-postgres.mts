import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

// Intentionally fail, rather than silently skip, when the dedicated database
// is absent. Never point this suite at a staging or production database.
const databaseUrl = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated integration database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname), "Only a local disposable database is allowed");
assert.equal(databaseUrl.pathname, "/nowww_ci", "Integration database must be named nowww_ci");
process.env.NOWWW_CONTROL_ROOM_ENABLED = "true";

/**
 * Control Room against real PostgreSQL: the things a mock cannot prove.
 * Two responders pressing Accept in the same instant, a request from somebody
 * who has not been verified, a responder reaching for a case outside their
 * area, and a location read that must leave a trace.
 */

const { prisma } = await import("../../lib/prisma");
const cases = await import("../../lib/control-room-cases");

const run = randomUUID().slice(0, 8);
const DURBAN = { lat: -29.8587, lng: 31.0218 };
const CAPE_TOWN = { lat: -33.9249, lng: 18.4241 };
const userIds: string[] = [];
const orgIds: string[] = [];

async function person(label: string, verified = true) {
  const id = randomUUID();
  await prisma.user.create({ data: {
    id, name: `${label} Person`, email: `${id}@example.invalid`, phone: `ci-${id}`,
    idVerifiedAt: verified ? new Date() : null, safetyTermsAcceptedAt: verified ? new Date() : null,
  } });
  userIds.push(id);
  return id;
}

async function organisation(label: string, over: Record<string, unknown> = {}) {
  const org = await prisma.responderOrg.create({ data: {
    name: `CI ${label} ${run}`, services: ["SECURITY"], regionLabel: "Durban",
    centreLat: DURBAN.lat, centreLng: DURBAN.lng, radiusKm: 20,
    fees: { SECURITY: 40000 }, approvalStatus: "APPROVED", ...over,
  } });
  orgIds.push(org.id);
  const member = await person(`${label} responder`);
  await prisma.responderMember.create({ data: { orgId: org.id, userId: member } });
  return { org, member };
}

let first: Awaited<ReturnType<typeof organisation>>;
let second: Awaited<ReturnType<typeof organisation>>;
let faraway: Awaited<ReturnType<typeof organisation>>;

before(async () => {
  // Other runs' approved organisations would change the quote; this suite
  // prices against its own, so it asks only where only its own cover.
  first = await organisation("first", { fees: { SECURITY: 40000 } });
  second = await organisation("second", { fees: { SECURITY: 35000 } });
  faraway = await organisation("faraway", { centreLat: CAPE_TOWN.lat, centreLng: CAPE_TOWN.lng });
});

after(async () => {
  try {
    const own = await prisma.safetyCase.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
    await prisma.safetyCaseEvent.deleteMany({ where: { caseId: { in: own.map((c) => c.id) } } });
    await prisma.safetyCase.deleteMany({ where: { id: { in: own.map((c) => c.id) } } });
    await prisma.responderOrg.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  } finally {
    await prisma.$disconnect();
  }
});

async function ask(customer: string, over: Record<string, unknown> = {}) {
  const priced = await cases.quoteFor(customer, { service: "SECURITY", ...DURBAN });
  assert.equal(priced.available, true);
  return cases.requestHelp(customer, {
    service: "SECURITY", urgency: "URGENT", ...DURBAN, place: "1 Test Street, Morningside, Durban",
    description: "Someone is trying the gate", agreedFeeCents: priced.available ? priced.maxFeeCents : 0, ...over,
  });
}

test("of many responders pressing Accept at once, exactly one gets the case", async () => {
  const customer = await person("racing");
  const c = await ask(customer);
  const results = await Promise.allSettled([
    ...Array.from({ length: 6 }, () => cases.acceptCase(first.member, c.id)),
    ...Array.from({ length: 6 }, () => cases.acceptCase(second.member, c.id)),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1, "a case was accepted twice");
  const row = await prisma.safetyCase.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(row.status, "ACCEPTED");
  assert.equal(await prisma.safetyCaseEvent.count({ where: { caseId: c.id, event: "accepted" } }), 1,
    "the timeline recorded more than one acceptance");
});

test("an unverified customer is refused on the server, and told the official numbers", async () => {
  const customer = await person("unverified", false);
  await assert.rejects(() => ask(customer), (err: Error & { status?: number }) => {
    assert.equal(err.status, 403);
    assert.match(err.message, /10111/);
    return true;
  });
  assert.equal(await prisma.safetyCase.count({ where: { userId: customer } }), 0);
});

test("a request at a price the customer did not see is refused", async () => {
  const customer = await person("stale price");
  await assert.rejects(() => ask(customer, { agreedFeeCents: 1 }), /fee has changed/);
  assert.equal(await prisma.safetyCase.count({ where: { userId: customer } }), 0);
});

test("one open request at a time", async () => {
  const customer = await person("twice");
  await ask(customer);
  await assert.rejects(() => ask(customer), /already have an open request/);
});

test("a responder cannot take a case outside their area, and cannot see it in their queue", async () => {
  const customer = await person("elsewhere");
  const c = await ask(customer);
  const queue = await cases.responderQueue(faraway.member);
  assert.equal(queue.waiting.some((w) => w.id === c.id), false, "a Cape Town responder was shown a Durban case");
  await assert.rejects(() => cases.acceptCase(faraway.member, c.id), /does not cover/);
});

test("before accepting, a queue shows the area; after, only the accepting organisation sees the pin, and every look is logged", async () => {
  const customer = await person("private");
  const c = await ask(customer);
  const waiting = (await cases.responderQueue(first.member)).waiting.find((w) => w.id === c.id);
  assert.ok(waiting, "the case was missing from a covering responder's queue");
  assert.equal(JSON.stringify(waiting).includes(String(DURBAN.lat)), false, "the queue leaked the pin");
  assert.equal(JSON.stringify(waiting).includes("Test Street"), false, "the queue leaked the street");

  await cases.acceptCase(first.member, c.id);
  const seen = await cases.responderCase(first.member, c.id);
  assert.equal(seen.location?.lat, DURBAN.lat);
  await assert.rejects(() => cases.responderCase(second.member, c.id), /not found/, "another organisation read an accepted case");
  assert.equal(await prisma.safetyCaseEvent.count({ where: { caseId: c.id, event: "location_viewed" } }), 1);
});

test("the customer's status only says help is coming once a responder has acted, and someone else's case does not exist", async () => {
  const customer = await person("watching");
  const stranger = await person("stranger");
  const c = await ask(customer);
  assert.doesNotMatch((await cases.customerCase(customer, c.id)).line, /accepted|on the way/i);
  await assert.rejects(() => cases.customerCase(stranger, c.id), /not found/);

  await cases.acceptCase(second.member, c.id);
  await cases.advanceByResponder(second.member, c.id, "EN_ROUTE");
  const view = await cases.customerCase(customer, c.id);
  assert.match(view.line, /is on the way/);
  assert.equal(view.responder, `CI second ${run}`);

  await assert.rejects(() => cases.advanceByResponder(second.member, c.id, "CLOSED", ""), /how this was resolved/);
  await cases.advanceByResponder(second.member, c.id, "CLOSED", "Checked the property, all clear");
  const closed = await cases.responderCase(second.member, c.id);
  assert.equal(closed.location, null, "a closed case still handed out the location");
  const timeline = await prisma.safetyCaseEvent.findMany({ where: { caseId: c.id }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(timeline.filter((e) => e.nextState).map((e) => e.nextState), ["SUBMITTED", "ACCEPTED", "EN_ROUTE", "CLOSED"]);
});

test("a customer can call off a false alarm, and a responder cannot then take it", async () => {
  const customer = await person("false alarm");
  const c = await ask(customer);
  await cases.cancelByCustomer(customer, c.id);
  await assert.rejects(() => cases.acceptCase(first.member, c.id), /already accepted|this stage/);
  assert.equal((await cases.customerCase(customer, c.id)).status, "CANCELLED");
});

test("a suspended organisation's members lose the queue at once", async () => {
  const { org, member } = await organisation("suspended");
  await prisma.responderOrg.update({ where: { id: org.id }, data: { approvalStatus: "SUSPENDED" } });
  await assert.rejects(() => cases.responderQueue(member), /approved responder organisation/);
});

// ---- the operator's side ----------------------------------------------

const admin = await import("../../lib/control-room-admin");

test("an identity is confirmed only after both documents were uploaded and opened", async () => {
  const customer = await person("to verify", false);
  await assert.rejects(() => admin.verifyIdentity(customer, null), /not uploaded: SA ID/);

  const doc = (kind: string, reviewed: boolean) => prisma.onboardingDocument.create({ data: {
    userId: customer, kind, storagePath: `ci/${customer}/${kind}/${randomUUID()}.jpg`,
    contentType: "image/jpeg", sizeBytes: 100, reviewedAt: reviewed ? new Date() : null,
  } });
  await doc("id", true);
  await doc("selfie", false);
  await assert.rejects(() => admin.verifyIdentity(customer, null), /Open this document before confirming: A selfie/,
    "a customer was verified from a selfie nobody opened");
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: customer } })).idVerifiedAt, null);

  await prisma.onboardingDocument.updateMany({ where: { userId: customer }, data: { reviewedAt: new Date() } });
  await admin.verifyIdentity(customer, null);
  assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: customer } })).idVerifiedAt);
  await prisma.onboardingDocument.deleteMany({ where: { userId: customer } });
});

test("an organisation cannot be created without a fee for every service, or security without PSIRA", async () => {
  const base = { name: `CI incomplete ${run}`, regionLabel: "Durban", centreLat: DURBAN.lat, centreLng: DURBAN.lng, radiusKm: 10 };
  await assert.rejects(() => admin.createOrganisation({ ...base, services: ["AMBULANCE"], fees: {} }), /fee for Ambulance/);
  await assert.rejects(() => admin.createOrganisation({ ...base, services: ["SECURITY"], fees: { SECURITY: 100 } }), /PSIRA/);
  await assert.rejects(() => admin.createOrganisation({ ...base, services: ["PIZZA"], fees: { PIZZA: 1 } }), /Choose the services/);
  const made = await admin.createOrganisation({ ...base, services: ["TOWING"], fees: { TOWING: 65000 } });
  orgIds.push(made.id);
  assert.equal(made.approvalStatus, "SUBMITTED", "an organisation was dispatchable before anyone approved it");
});

test("a driver's account cannot answer cases, and nobody answers for two organisations", async () => {
  const driverUser = await person("driver account");
  await prisma.user.update({ where: { id: driverUser }, data: { role: "DRIVER" } });
  const email = (await prisma.user.findUniqueOrThrow({ where: { id: driverUser } })).email;
  await assert.rejects(() => admin.addMember(first.org.id, email), /driver or store account/);

  const firstMemberEmail = (await prisma.user.findUniqueOrThrow({ where: { id: first.member } })).email;
  await assert.rejects(() => admin.addMember(second.org.id, firstMemberEmail), /another organisation/);
});

test("an operator can end a stuck case with a reason on the timeline, but not cancel one already arrived at", async () => {
  const customer = await person("stuck");
  const c = await ask(customer);
  await assert.rejects(() => admin.operatorEnd(c.id, "CLOSED", "", null), /Reason is required/);
  await admin.operatorEnd(c.id, "CLOSED", "Nobody accepted; customer called 10111", null);
  const ended = await prisma.safetyCaseEvent.findFirstOrThrow({ where: { caseId: c.id, event: "closed" } });
  assert.equal(ended.actorType, "OPERATOR");

  const other = await person("arrived");
  const d = await ask(other);
  await cases.acceptCase(first.member, d.id);
  await cases.advanceByResponder(first.member, d.id, "ARRIVED");
  await assert.rejects(() => admin.operatorEnd(d.id, "CANCELLED", "Testing a cancel", null), /closed, not cancelled/);
});

// ---- calling -----------------------------------------------------------

test("calls: nobody to call before acceptance, never to a customer who said it is unsafe, never by a stranger, and no number on the timeline", async () => {
  const dialled: URLSearchParams[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith("https://api.twilio.com/")) {
      dialled.push(new URLSearchParams(String(init?.body ?? "")));
      return new Response("{}", { status: 201 });
    }
    return realFetch(input, init);
  }) as typeof fetch;
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: "ACci", TWILIO_AUTH_TOKEN: "t", NOWWW_VOICE_NUMBER: "+27100000000" });
  try {
    // Unique per run: phone numbers are unique, and a fixed one collides with
    // anything else in the database that happens to use it.
    const digits = () => String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
    const customerPhone = `+2782${digits()}`;
    const responderPhone = `+2783${digits()}`;
    const customer = await person("caller");
    await prisma.user.update({ where: { id: customer }, data: { phone: customerPhone } });
    await prisma.user.update({ where: { id: first.member }, data: { phone: responderPhone } });
    const c = await ask(customer);
    await assert.rejects(() => cases.customerCallsResponder(customer, c.id), /nobody to call until a responder accepts/);

    await cases.acceptCase(first.member, c.id);
    const placed = await cases.customerCallsResponder(customer, c.id);
    assert.equal(placed.placed, true);
    assert.equal(JSON.stringify(placed).includes(responderPhone.slice(3)), false, "the customer was told the responder's number");
    assert.equal(dialled.at(-1)?.get("From"), "+27100000000");

    await cases.responderCallsCustomer(first.member, c.id);
    assert.equal(dialled.length, 2);

    const stranger = await person("not on the case");
    await assert.rejects(() => cases.customerCallsResponder(stranger, c.id), /not found/);
    await assert.rejects(() => cases.responderCallsCustomer(second.member, c.id), /not found/);

    const events = await prisma.safetyCaseEvent.findMany({ where: { caseId: c.id, event: "call_requested" } });
    assert.equal(events.length, 2);
    const timeline = JSON.stringify(events);
    assert.equal(timeline.includes(responderPhone.slice(3)) || timeline.includes(customerPhone.slice(3)), false,
      "a phone number was written to the timeline");

    const hiding = await person("hiding");
    const quiet = await ask(hiding, { safeToTalk: false });
    await cases.acceptCase(first.member, quiet.id);
    assert.equal((await cases.responderCase(first.member, quiet.id)).canCall, false);
    await assert.rejects(() => cases.responderCallsCustomer(first.member, quiet.id), /not safe to talk/);
    assert.equal(dialled.length, 2, "a customer who said it was unsafe to talk was rung");
  } finally {
    globalThis.fetch = realFetch;
  }
});
