import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

// Intentionally fail, rather than silently skip, when the dedicated database
// is absent. Never point this suite at a staging or production database.
const databaseUrl = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated integration database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname), "Only a local disposable database is allowed");
assert.equal(databaseUrl.pathname, "/nowww_ci", "Integration database must be named nowww_ci");

/**
 * Control Room through Noah on WhatsApp, on real PostgreSQL: linking a number
 * by a code from the account, asking for help one message at a time, the
 * updates that follow, and CALL and CANCEL -- each through the real turn
 * handler, with only Meta and Twilio stood in for.
 */

Object.assign(process.env, {
  NOWWW_CONTROL_ROOM_ENABLED: "true",
  WHATSAPP_PHONE_NUMBER_ID: "100200300", WHATSAPP_ACCESS_TOKEN: "ci-token",
  WHATSAPP_RESPONDER_TEMPLATE: "control_room_new_request",
  TWILIO_ACCOUNT_SID: "ACci", TWILIO_AUTH_TOKEN: "ci", NOWWW_VOICE_NUMBER: "+27100000000",
  NEXT_PUBLIC_APP_URL: "https://nowww.example",
});

type Sent = { to: string; type: string; body?: string; template?: { name: string; variables: string[] } };
const sent: Sent[] = [];
let calls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://graph.facebook.com/")) {
    const body = JSON.parse(String(init?.body ?? "{}"));
    sent.push({
      to: body.to, type: body.type, body: body.text?.body,
      template: body.template ? { name: body.template.name, variables: (body.template.components?.[0]?.parameters ?? []).map((p: { text: string }) => p.text) } : undefined,
    });
    return new Response("{}", { status: 200 });
  }
  if (url.startsWith("https://api.twilio.com/")) { calls++; return new Response("{}", { status: 201 }); }
  if (url.startsWith("https://api.mapbox.com/")) return new Response(JSON.stringify({ features: [] }), { status: 200 });
  return realFetch(input, init);
}) as typeof fetch;

const { prisma } = await import("../../lib/prisma");
const { handleWhatsAppTurn } = await import("../../lib/messaging/whatsapp-turn");
const { issueLinkCode } = await import("../../lib/messaging/whatsapp-link");
const cases = await import("../../lib/control-room-cases");
const { notifyCustomerOnWhatsApp } = await import("../../lib/control-room-notify");

const run = randomUUID().slice(0, 8);
const digits = () => String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
// Bloemfontein, far from the Durban responders the other integration file
// creates: the files run at the same time, and overlapping areas would change
// each other's quotes.
const PIN = { lat: -29.0852, lng: 26.1596 };
const userIds: string[] = [];
const orgIds: string[] = [];
const phones: string[] = [];

async function person(label: string, verified = true) {
  const id = randomUUID();
  await prisma.user.create({ data: {
    id, name: `${label} Person`, email: `${id}@example.invalid`, phone: `+2782${digits()}`,
    idVerifiedAt: verified ? new Date() : null, safetyTermsAcceptedAt: verified ? new Date() : null,
  } });
  userIds.push(id);
  return id;
}

let responder: string;
let responderPhone: string;

before(async () => {
  const org = await prisma.responderOrg.create({ data: {
    name: `CI WhatsApp Response ${run}`, services: ["SECURITY"], regionLabel: "Bloemfontein",
    centreLat: PIN.lat, centreLng: PIN.lng, radiusKm: 15, fees: { SECURITY: 45000 }, approvalStatus: "APPROVED",
  } });
  orgIds.push(org.id);
  responder = await person("responder");
  responderPhone = (await prisma.user.findUniqueOrThrow({ where: { id: responder } })).phone;
  await prisma.responderMember.create({ data: { orgId: org.id, userId: responder } });
});

after(async () => {
  try {
    const own = await prisma.safetyCase.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
    await prisma.safetyCaseEvent.deleteMany({ where: { caseId: { in: own.map((c) => c.id) } } });
    await prisma.safetyCase.deleteMany({ where: { id: { in: own.map((c) => c.id) } } });
    await prisma.whatsAppThread.deleteMany({ where: { phone: { in: phones } } });
    await prisma.responderOrg.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  } finally {
    globalThis.fetch = realFetch;
    await prisma.$disconnect();
  }
});

function chat() {
  const phone = `2782${digits()}`;
  phones.push(phone);
  let n = 0;
  const send = async (text: string, location?: { lat: number; lng: number; name: string | null; address: string | null }) =>
    (await handleWhatsAppTurn({ from: phone, messageId: `wamid.${run}.${phone}.${n++}`, text, fromButton: false, timestamp: 1, ...(location ? { location } : {}) })).text;
  return { phone, send };
}

async function linked(label: string, verified = true) {
  const userId = await person(label, verified);
  const c = chat();
  const { message } = await issueLinkCode(userId);
  const reply = await c.send(message.toLowerCase().replace(" ", "  "));
  assert.match(reply, /^Linked to/, reply);
  return { ...c, userId };
}

test("a number is linked only by a code from the signed-in account, once, and only while fresh", async () => {
  const userId = await person("linker");
  const c = chat();
  assert.match(await c.send("LINK 3334AB"), /didn't work/);

  const { message } = await issueLinkCode(userId);
  assert.match(await c.send(message), /^Linked to linker's NOWWW account/);
  const thread = await prisma.whatsAppThread.findUniqueOrThrow({ where: { phone: c.phone } });
  assert.equal(thread.userId, userId);

  const other = chat();
  assert.match(await other.send(message), /didn't work/, "a used code linked a second number");

  const expired = await issueLinkCode(userId);
  await prisma.whatsAppLinkCode.updateMany({ where: { userId }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.match(await other.send(expired.message), /didn't work/, "an expired code linked a number");

  const fresh = await issueLinkCode(userId);
  assert.match(await other.send(fresh.message), /^Linked/);
  assert.equal((await prisma.whatsAppThread.findUniqueOrThrow({ where: { phone: c.phone } })).userId, null,
    "linking a new number left the old one acting for the account");

  assert.match(await other.send("UNLINK"), /^Unlinked/);
  assert.equal((await prisma.whatsAppThread.findUniqueOrThrow({ where: { phone: other.phone } })).userId, null);
});

test("guessing codes is cut off after five tries", async () => {
  const c = chat();
  for (let i = 0; i < 5; i++) assert.match(await c.send(`LINK 3334A${"BCDEF"[i]}`), /didn't work/);
  assert.match(await c.send("LINK 3334AG"), /Too many codes/);
});

test("an unlinked number asking for help is given the official numbers and told how to link, and nothing is created", async () => {
  const c = chat();
  const reply = await c.send("SOS");
  assert.match(reply, /10111/);
  assert.match(reply, /\/help\/verify/);
  assert.equal(await prisma.safetyCase.count({ where: { userId: { in: userIds } , place: "never" } }), 0);
});

test("a linked but unverified account is told what is missing", async () => {
  const c = await linked("unverified", false);
  const reply = await c.send("sos");
  assert.match(reply, /identity checked/);
  assert.match(reply, /10111/);
});

test("the whole request, one message at a time, with the official numbers on every prompt", async () => {
  const c = await linked("asker");
  const prompts: string[] = [];
  const ask = async (text: string, location?: Parameters<typeof c.send>[1]) => { const r = await c.send(text, location); prompts.push(r); return r; };

  assert.match(await ask("SOS"), /immediate danger/);
  assert.match(await ask("2"), /How soon/);
  assert.match(await ask("1"), /What help do you need/);
  assert.match(await ask("4"), /Where are you/);             // 4 = Security
  assert.match(await ask("", { ...PIN, name: null, address: "12 Test Road, Westdene, Bloemfontein" }), /Got your location: 12 Test Road/);
  assert.match(await ask("1"), /Anything the responder should know/);
  // A note that would trip the safety check stays part of the request.
  const review = await ask("A man with a gun is at the gate");
  assert.match(review, /Fee: R\s?450[.,]00/);
  assert.match(review, /Reply YES to request help/);
  for (const p of prompts.slice(0, 4)) assert.match(p, /10111/, `a prompt without the official numbers: ${p}`);

  sent.length = 0;
  const done = await ask("YES");
  assert.match(done, /Sent to responders near you\. Your reference is CR-/);
  const c1 = await prisma.safetyCase.findFirstOrThrow({ where: { userId: c.userId } });
  assert.equal(c1.service, "SECURITY");
  assert.equal(c1.urgency, "URGENT");
  assert.equal(c1.lat, PIN.lat);
  assert.equal(c1.feeCents, 45000);
  assert.equal(c1.description, "A man with a gun is at the gate");

  // The responder's phone got the approved template, with the suburb and not the street.
  const alert = sent.find((s) => s.type === "template");
  assert.ok(alert, "no responder was alerted");
  assert.equal(alert!.to, responderPhone.replace("+", ""));
  assert.deepEqual(alert!.template, { name: "control_room_new_request", variables: ["Security", "Urgent help", "Westdene, Bloemfontein", c1.reference] });

  assert.match(await c.send("status"), /Waiting for one to accept/);
  assert.match(await c.send("call"), /nobody to call until a responder accepts/);

  // The responder accepts on the dashboard; the customer hears about it on WhatsApp.
  sent.length = 0;
  await cases.acceptCase(responder, c1.id);
  await notifyCustomerOnWhatsApp(c1.id);
  const update = sent.find((s) => s.type === "text");
  assert.ok(update, "the customer was not told on WhatsApp");
  assert.equal(update!.to, c.phone);
  assert.match(update!.body!, new RegExp(`CI WhatsApp Response ${run} has accepted`));
  assert.match(update!.body!, /Reply CALL/);

  const before = calls;
  assert.match(await c.send("CALL"), /Your phone will ring from a NOWWW number/);
  assert.equal(calls, before + 1);

  // Cancelling asks first, so one stray word cannot call off help.
  assert.match(await c.send("cancel"), /Reply YES to cancel/);
  assert.match(await c.send("no wait"), /still open/);
  assert.equal((await prisma.safetyCase.findUniqueOrThrow({ where: { id: c1.id } })).status, "ACCEPTED");
  await c.send("cancel");
  assert.match(await c.send("YES"), /is cancelled/);
  assert.equal((await prisma.safetyCase.findUniqueOrThrow({ where: { id: c1.id } })).status, "CANCELLED");
});

test("STOP part-way through asks nothing of anyone", async () => {
  const c = await linked("stopper");
  await c.send("SOS");
  await c.send("1");
  assert.match(await c.send("stop"), /Stopped\. Nothing was requested/);
  assert.equal(await prisma.safetyCase.count({ where: { userId: c.userId } }), 0);
});

test("danger from a linked number gets the official numbers first, then the offer", async () => {
  const c = await linked("in danger");
  const reply = await c.send("someone is breaking in");
  assert.ok(reply.indexOf("10111") < reply.indexOf("reply SOS"), "Control Room was offered before the official numbers");
  assert.match(reply, /reply SOS/);
});
