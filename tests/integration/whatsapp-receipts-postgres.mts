import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import {syntheticLivePayment} from "../support/verified-live-payment";
const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname));
assert.equal(database.pathname, "/nowww_ci");
Object.assign(process.env, { WHATSAPP_PHONE_NUMBER_ID: "100200300", WHATSAPP_ACCESS_TOKEN: "ci-only-token", NEXT_PUBLIC_APP_URL: "https://nowww.co.za" });
const { prisma } = await import("../../lib/prisma");
const { prepareWhatsAppReceipt, activateWhatsAppReceipt, recoverWhatsAppReceipts } = await import("../../lib/messaging/whatsapp-receipts");
const { enqueueWhatsAppMessages, flushWhatsAppInbox } = await import("../../lib/messaging/whatsapp-queue");
const fixtures: { userId: string; bookingId: string; phone: string }[] = [];
const idFor = (id: string) => createHash("sha256").update(`nowww:whatsapp:payment-receipt:${id}`).digest("hex");
async function fixture(testMode=false) {
  const key = randomUUID(); const phone = `receipt-${key}`;
  const user = await prisma.user.create({ data: { email: `${key}@example.invalid`, phone, name: "Receipt fixture" } });
  const booking = await prisma.booking.create({ data: { userId: user.id, type: "GROCERY", total: 40, totalCents: 4000 } });
  await prisma.whatsAppThread.create({ data: { phone, userId: user.id, linkedAt: new Date() } });
  const f = { userId: user.id, bookingId: booking.id, phone }; fixtures.push(f);
  await prepareWhatsAppReceipt({ ...f, timestamp: Date.now() / 1000, testMode }); return f;
}
async function markPaid(f:{bookingId:string}){
 const p=syntheticLivePayment(f.bookingId,4000,"PENDING"),e=p.paymentEvents[0];
 await prisma.booking.update({where:{id:f.bookingId},data:{paymentStatus:"PAID",paidAt:new Date(),paymentProvider:"stripe",stripeSessionId:p.stripeSessionId,stripePaymentIntentId:p.stripePaymentIntentId,aiAgentLog:p.aiAgentLog}});
 await prisma.paymentEvent.create({data:{bookingId:f.bookingId,provider:"stripe",providerEventId:e.providerEventId,type:e.type,status:"PROCESSED",amountCents:4000,currency:"zar",paymentIntentId:e.paymentIntentId,sessionId:e.sessionId}});
}
const row = (f: { bookingId: string }) => prisma.whatsAppInbox.findUniqueOrThrow({ where: { id: idFor(f.bookingId) } });
after(async () => {
  await prisma.whatsAppInbox.deleteMany({ where: { OR: [{ id: { in: fixtures.map(f => idFor(f.bookingId)) } }, { phoneKey: { in: fixtures.map(f => createHash("sha256").update(f.phone).digest("hex")) } }] } });
  await prisma.whatsAppThread.deleteMany({ where: { phone: { in: fixtures.map(f => f.phone) } } });
  await prisma.paymentEvent.deleteMany({where:{bookingId:{in:fixtures.map(f=>f.bookingId)}}});
  await prisma.booking.deleteMany({ where: { id: { in: fixtures.map(f => f.bookingId) } } });
  await prisma.user.deleteMany({ where: { id: { in: fixtures.map(f => f.userId) } } });
  await prisma.$disconnect();
});
test("PostgreSQL outbox stays dormant until verified PAID, then recovers once and delivers without another order turn", async () => {
  const f = await fixture();
  await prepareWhatsAppReceipt({ ...f, timestamp: Date.now() / 1000, testMode: false });
  assert.equal(await activateWhatsAppReceipt(f.bookingId), false);
  assert.equal((await row(f)).status, "AWAITING_PAYMENT");
  let sends = 0; let turns = 0;
  const dependencies = { send: (async ({ text }: { text: string }) => { sends++; assert.match(text, /Payment confirmed\. Order total/); assert.match(text, /nowww.co.za\/track/); return { ok: true, retryable: false, unreachable: false }; }) as never, turn: (async () => { turns++; throw new Error("receipt must never be interpreted as a customer turn"); }) as never };
  await flushWhatsAppInbox(1, dependencies); assert.equal(sends, 0);
  await markPaid(f);
  await recoverWhatsAppReceipts(); assert.equal((await row(f)).status, "READY");
  assert.equal(await activateWhatsAppReceipt(f.bookingId), false);
  await flushWhatsAppInbox(1, dependencies); await recoverWhatsAppReceipts(); await flushWhatsAppInbox(1, dependencies);
  assert.equal(sends, 1); assert.equal(turns, 0);
  assert.equal((await row(f)).phone, null); assert.equal((await row(f)).payload, null);
});
test("unlinking between activation and send suppresses a ready receipt and clears private payload", async () => {
  const f = await fixture(); await markPaid(f);
  assert.equal(await activateWhatsAppReceipt(f.bookingId), true);
  await prisma.whatsAppThread.update({ where: { phone: f.phone }, data: { userId: null, linkedAt: null } });
  let sent = 0;
  await flushWhatsAppInbox(1, { send: (async () => { sent++; throw new Error("must not send"); }) as never });
  assert.equal(sent, 0); const receipt = await row(f); assert.equal(receipt.status, "SUPPRESSED"); assert.equal(receipt.phone, null); assert.equal(receipt.payload, null);
});
test("expired payment windows clear PII; rebound accounts and cancelled payments cannot receive receipts", async () => {
  for (const mode of ["expired", "rebound", "cancelled"]) {
    const f=await fixture();await markPaid(f);if(mode==="cancelled")await prisma.booking.update({where:{id:f.bookingId},data:{status:"CANCELLED"}});
    if (mode === "expired") await prisma.whatsAppInbox.update({ where: { id: idFor(f.bookingId) }, data: { serviceWindowEndsAt: new Date(0) } });
    if (mode === "rebound") await prisma.whatsAppThread.update({ where: { phone: f.phone }, data: { userId: fixtures[0].userId } });
    await recoverWhatsAppReceipts(); const receipt = await row(f);
    assert.equal(receipt.status, mode === "expired" ? "EXPIRED" : "SUPPRESSED"); assert.equal(receipt.phone, null); assert.equal(receipt.payload, null);
  }
});
test("an ambiguous confirmed-checkout turn is not automatically replayed", async () => {
  const f = await fixture();
  await prisma.whatsAppThread.update({ where: { phone: f.phone }, data: { flow: { kind: "noah", checkout: { phase: "quoted", userId: f.userId } } } });
  const messageId = `wamid.${randomUUID()}`;
  await enqueueWhatsAppMessages([{ from: f.phone, messageId, text: "CONFIRM ORDER", timestamp: Date.now() / 1000, fromButton: false }]);
  let turns = 0;
  const dependencies = { turn: (async () => { turns++; throw new Error("ambiguous confirmation boundary"); }) as never, send: (async () => ({ ok: true, retryable: false, unreachable: false })) as never };
  await flushWhatsAppInbox(1, dependencies); await flushWhatsAppInbox(1, dependencies);
  assert.equal(turns, 1);
  const item = await prisma.whatsAppInbox.findUniqueOrThrow({ where: { id: createHash("sha256").update(messageId).digest("hex") } });
  assert.equal(item.safeToRetry, false); assert.equal(item.status, "REVIEW"); assert.equal(item.reviewRequired, true);
});
test("a saved account-specific checkout reply cannot leak to an unlinked number on send retry", async () => {
  const f = await fixture(); const messageId = `wamid.${randomUUID()}`;
  await enqueueWhatsAppMessages([{ from: f.phone, messageId, text: "CHECKOUT", timestamp: Date.now() / 1000, fromButton: false }]);
  let sends = 0;
  const dependencies = { turn: (async () => ({ text: "Account-specific payment link", acted: true, ownerUserId: f.userId })) as never, send: (async () => { sends++; return { ok: false, retryable: true, unreachable: false }; }) as never };
  await flushWhatsAppInbox(1, dependencies);
  const id = createHash("sha256").update(messageId).digest("hex");
  await prisma.whatsAppInbox.update({ where: { id }, data: { nextAttemptAt: new Date(0) } });
  await prisma.whatsAppThread.update({ where: { phone: f.phone }, data: { userId: null, linkedAt: null } });
  await flushWhatsAppInbox(1, dependencies); assert.equal(sends, 1);
  assert.equal((await prisma.whatsAppInbox.findUniqueOrThrow({ where: { id } })).status, "SUPPRESSED");
});
test("inactive checkout addresses and account quotes are removed after a day", async () => {
  const f = await fixture();
  await prisma.whatsAppThread.update({ where: { phone: f.phone }, data: { flowAt: new Date(0), flow: { kind: "noah", history: ["bread"], checkout: { candidate: { address: "private address", lat: -29.8, lng: 31 }, quoteToken: "private account quote" } } } });
  await recoverWhatsAppReceipts();
  const flow = (await prisma.whatsAppThread.findUniqueOrThrow({ where: { phone: f.phone } })).flow;
  assert.deepEqual(flow, { kind: "noah", history: ["bread"] });
});

 test("test terminal and unproven live PAID receipts cannot send; a processed event can activate a dormant receipt",async()=>{
  const testOrder=await fixture(true);await prisma.booking.update({where:{id:testOrder.bookingId},data:{paymentStatus:"TEST_PAID"}});
  const legacy=await fixture();await prisma.booking.update({where:{id:legacy.bookingId},data:{paymentStatus:"PAID"}});
  assert.equal(await activateWhatsAppReceipt(legacy.bookingId),false);
  await recoverWhatsAppReceipts();assert.equal((await row(testOrder)).status,"SUPPRESSED");assert.equal((await row(testOrder)).payload,null);
  assert.equal((await row(legacy)).status,"AWAITING_PAYMENT");
  await markPaid(legacy);await recoverWhatsAppReceipts();assert.equal((await row(legacy)).status,"READY");
  await prisma.booking.update({where:{id:legacy.bookingId},data:{aiAgentLog:{payment:{receiptMode:"live",provider:"stripe"},refund:{status:"pending"}}}});
  let sends=0;await flushWhatsAppInbox(1,{send:(async()=>{sends++;throw new Error("must not send")}) as never});
  assert.equal(sends,0);assert.equal((await row(legacy)).status,"SUPPRESSED");
 });
