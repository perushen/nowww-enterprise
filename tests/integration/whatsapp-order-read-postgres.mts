import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

assertIntegrationDatabaseTarget();
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
  NOWWW_ALLOW_EXTERNAL_AI: "false", NOAH_PUBLIC_RESEARCH_ENABLED: "false", NOWWW_CONTROL_ROOM_ENABLED: "false",
  WHATSAPP_PHONE_NUMBER_ID: "100200300", WHATSAPP_ACCESS_TOKEN: "controlled-test-no-outbound", NEXT_PUBLIC_APP_URL: "https://nowww.example",
});
delete process.env.VERCEL_ENV;
const { prisma } = await import("../../lib/prisma");
const { POST: webOrder } = await import("../../app/api/agent/order/route");
const { handleWhatsAppTurn } = await import("../../lib/messaging/whatsapp-turn");
const { enqueueWhatsAppMessages, flushWhatsAppInbox } = await import("../../lib/messaging/whatsapp-queue");
const { issueLinkCode, redeemLinkCode, unlinkNumber } = await import("../../lib/messaging/whatsapp-link");
const fixtures: Array<{ phone: string; userId: string; bookingId: string }> = [];
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
async function fixture() {
  const key = randomUUID(); const phone = `2782${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  const user = await prisma.user.create({ data: { email: `${key}@example.invalid`, name: "Controlled linked customer", phone: `+${phone}` } });
  const booking = await prisma.booking.create({ data: { userId: user.id, type: "GROCERY", status: "ASSIGNED", paymentStatus: "UNPAID", total: 40, totalCents: 4000, otpCode: "991122" } });
  const f = { phone, userId: user.id, bookingId: booking.id }; fixtures.push(f);
  const link = await issueLinkCode(user.id); assert.equal((await redeemLinkCode(phone, link.code))?.userId, user.id);
  return f;
}
const message = (f: { phone: string }, text = "Where is my order?") => ({ from: f.phone, text, messageId: `wamid.${randomUUID()}`, fromButton: false, timestamp: Date.now() / 1000 });
const sent = { ok: true, retryable: false, unreachable: false };
after(async () => {
  await prisma.whatsAppInbox.deleteMany({ where: { phoneKey: { in: fixtures.map(f => hash(f.phone)) } } });
  await prisma.whatsAppThread.deleteMany({ where: { phone: { in: fixtures.map(f => f.phone) } } });
  await prisma.booking.deleteMany({ where: { id: { in: fixtures.map(f => f.bookingId) } } });
  await prisma.user.deleteMany({ where: { id: { in: fixtures.map(f => f.userId) } } });
  await prisma.$disconnect();
});

test("real web route and native WhatsApp read the same owned PostgreSQL order after explicit account-code linking", async () => {
  const f = await fixture();
  const response = await webOrder(new Request("https://nowww.example/api/agent/order", { method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": f.userId }, body: JSON.stringify({ message: `Track order ${f.bookingId}` }) }));
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
  const web = await response.json(); assert.equal(web.model, "authorized-order-read");
  const chat = await handleWhatsAppTurn(message(f, `Track order ${f.bookingId}`), undefined, async () => { throw new Error("Must not call model"); }, { durableInbox: true });
  assert.equal(chat.ownerUserId, f.userId); assert.equal(chat.acted, false);
  assert.equal(chat.text.split("Checked")[0], web.reply.split("Checked")[0]);
  assert.match(chat.text, /order status assigned; payment status unpaid/);
  for (const value of [f.userId, f.phone, "991122", "Controlled linked customer"]) assert.ok(!chat.text.includes(value));
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } }); assert.equal(booking.paymentStatus, "UNPAID"); assert.equal(booking.status, "ASSIGNED");
});

test("native recent-orders lookup never exposes a second customer's PostgreSQL row", async () => {
  const first = await fixture(); const second = await fixture();
  const reply = await handleWhatsAppTurn(message(first), undefined, undefined, { durableInbox: true });
  assert.match(reply.text, new RegExp(first.bookingId)); assert.ok(!reply.text.includes(second.bookingId));
  const other = await handleWhatsAppTurn(message(first, `Order status ${second.bookingId}`), undefined, undefined, { durableInbox: true });
  const missing = await handleWhatsAppTurn(message(first, "Order status missing-order"), undefined, undefined, { durableInbox: true });
  assert.equal(other.text, missing.text); assert.match(other.text, /could not find.*your account/i);
});

test("durable duplicate inbound delivery composes and sends exactly once with real owner-scoped read", async () => {
  const f = await fixture(); const inbound = message(f);
  const insertions = await Promise.all([enqueueWhatsAppMessages([inbound]), enqueueWhatsAppMessages([inbound])]);
  assert.equal(insertions.reduce((sum, result) => sum + result.inserted, 0), 1);
  let composed = 0; let delivered = 0;
  const dependencies = { turn: (async (...args: Parameters<typeof handleWhatsAppTurn>) => { composed++; return handleWhatsAppTurn(...args); }) as typeof handleWhatsAppTurn, send: (async ({ text }: { text: string }) => { delivered++; assert.match(text, new RegExp(f.bookingId)); return sent; }) as never };
  await Promise.all([flushWhatsAppInbox(1, dependencies), flushWhatsAppInbox(1, dependencies)]);
  assert.equal(composed, 1); assert.equal(delivered, 1);
  const row = await prisma.whatsAppInbox.findUniqueOrThrow({ where: { id: hash(inbound.messageId) } });
  assert.equal(row.status, "SENT"); assert.equal(row.reply, null); assert.equal(row.payload, null); assert.equal(row.phone, null);
});

test("retrying an outbound order reply after unlink/rebind suppresses disclosure without rerunning the read", async () => {
  for (const rebound of [false, true]) {
    const f = await fixture(); const inbound = message(f); await enqueueWhatsAppMessages([inbound]);
    let composed = 0; let delivered = 0;
    const deps = { turn: (async (...args: Parameters<typeof handleWhatsAppTurn>) => { composed++; return handleWhatsAppTurn(...args); }) as typeof handleWhatsAppTurn, send: (async () => { delivered++; return { ok: false, retryable: true, unreachable: false }; }) as never };
    await flushWhatsAppInbox(1, deps);
    const id = hash(inbound.messageId);
    assert.equal((await prisma.whatsAppInbox.findUniqueOrThrow({ where: { id } })).status, "READY");
    if (rebound) { const other = await fixture(); const link = await issueLinkCode(other.userId); await redeemLinkCode(f.phone, link.code); }
    else await unlinkNumber(f.phone);
    await prisma.whatsAppInbox.update({ where: { id }, data: { nextAttemptAt: new Date(0) } });
    await flushWhatsAppInbox(1, deps);
    assert.equal(composed, 1); assert.equal(delivered, 1);
    const row = await prisma.whatsAppInbox.findUniqueOrThrow({ where: { id } }); assert.equal(row.status, "SUPPRESSED"); assert.equal(row.phone, null); assert.equal(row.payload, null); assert.equal(row.reply, null);
  }
});

test("same-owner outbound retry sends the saved result without another model, read turn or booking", async () => {
  const f = await fixture(); const inbound = message(f); await enqueueWhatsAppMessages([inbound]);
  let composed = 0; const deliveries: string[] = [];
  const deps = { turn: (async (...args: Parameters<typeof handleWhatsAppTurn>) => { composed++; return handleWhatsAppTurn(...args); }) as typeof handleWhatsAppTurn, send: (async ({ text }: { text: string }) => { deliveries.push(text); return deliveries.length === 1 ? { ok: false, retryable: true, unreachable: false } : sent; }) as never };
  const before = await prisma.booking.count({ where: { userId: f.userId } });
  await flushWhatsAppInbox(1, deps);
  await prisma.whatsAppInbox.update({ where: { id: hash(inbound.messageId) }, data: { nextAttemptAt: new Date(0) } });
  await flushWhatsAppInbox(1, deps);
  assert.equal(composed, 1); assert.equal(deliveries.length, 2); assert.equal(deliveries[0], deliveries[1]);
  assert.equal(await prisma.booking.count({ where: { userId: f.userId } }), before);
  assert.equal((await prisma.whatsAppInbox.findUniqueOrThrow({ where: { id: hash(inbound.messageId) } })).status, "SENT");
});

test("expired LINK and phone match alone cannot reveal orders; changed role is checked now", async () => {
  const f = await fixture();
  await prisma.whatsAppThread.update({ where: { phone: f.phone }, data: { linkedAt: new Date(0) } });
  assert.match((await handleWhatsAppTurn(message(f), undefined, undefined, { durableInbox: true })).text, /Link your signed-in/);
  await unlinkNumber(f.phone);
  assert.match((await handleWhatsAppTurn(message(f), undefined, undefined, { durableInbox: true })).text, /Link your signed-in/);
  const link = await issueLinkCode(f.userId); await redeemLinkCode(f.phone, link.code);
  await prisma.user.update({ where: { id: f.userId }, data: { role: "DRIVER" } });
  const driver = await handleWhatsAppTurn(message(f), undefined, undefined, { durableInbox: true });
  assert.match(driver.text, /cannot use customer order lookup/); assert.ok(!driver.text.includes(f.bookingId));
});
