import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Only a local disposable database is allowed");
assert.equal(database.pathname, "/nowww_ci", "Integration database must be named nowww_ci");
Object.assign(process.env, {
  WHATSAPP_PHONE_NUMBER_ID: "100200300", WHATSAPP_ACCESS_TOKEN: "ci-token",
  NOWWW_CONTROL_ROOM_ENABLED: "false", NEXT_PUBLIC_APP_URL: "https://nowww.example",
});

const { prisma } = await import("../../lib/prisma");
const { enqueueWhatsAppMessages, flushWhatsAppInbox, whatsappQueueHealth } = await import("../../lib/messaging/whatsapp-queue");
const { GET: recovery } = await import("../../app/api/cron/whatsapp/route");
const phones: string[] = [];
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function message(text = "bread", phone?: string) {
  const from = phone ?? `2782${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  if (!phones.includes(from)) phones.push(from);
  return { from, text, messageId: `wamid.${randomUUID()}`, fromButton: false, timestamp: Math.floor(Date.now() / 1000) };
}
const sent = { ok: true, retryable: false, unreachable: false };
const retry = { ok: false, retryable: true, unreachable: false };
const refuse = { ok: false, retryable: false, unreachable: false };
const turn = (async () => ({ text: "Review on NOWWW. Nothing was ordered.", acted: false })) as never;
const send = (async () => sent) as never;
async function due(id: string) {
  await prisma.whatsAppInbox.update({ where: { id: hash(id) }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
}
async function row(id: string) { return prisma.whatsAppInbox.findUniqueOrThrow({ where: { id: hash(id) } }); }

after(async () => {
  await prisma.whatsAppInbox.deleteMany({ where: { phoneKey: { in: phones.map(hash) } } });
  await prisma.whatsAppThread.deleteMany({ where: { phone: { in: phones } } });
  await prisma.opsHeartbeat.deleteMany({ where: { name: { in: ["whatsapp", "whatsapp-recovery"] } } });
  await prisma.$disconnect();
});

test("simultaneous redelivery and overlapping workers produce one turn", async () => {
  const m = message();
  const inserts = await Promise.all([enqueueWhatsAppMessages([m]), enqueueWhatsAppMessages([m])]);
  assert.equal(inserts.reduce((n, value) => n + value.inserted, 0), 1);
  let turns = 0;
  const count = (async () => { turns++; return { text: "Found bread", acted: false }; }) as never;
  await Promise.all([flushWhatsAppInbox(1, { turn: count, send }), flushWhatsAppInbox(1, { turn: count, send })]);
  assert.equal(turns, 1);
  const receipt = await row(m.messageId);
  assert.equal(receipt.status, "SENT");
  assert.equal(receipt.phone, null);
  assert.equal(receipt.payload, null);
  assert.equal(receipt.reply, null);
  assert.notEqual(receipt.id, m.messageId);
  assert.notEqual(receipt.phoneKey, m.from);
});

test("a stopped fast path leaves durable work for the scheduler", async () => {
  const m = message();
  await enqueueWhatsAppMessages([m]);
  assert.equal((await row(m.messageId)).status, "PENDING");
  await flushWhatsAppInbox(1, { turn, send });
  assert.equal((await row(m.messageId)).status, "SENT");
});

test("a sender retry resumes the saved second part without rerunning the turn", async () => {
  const m = message(); await enqueueWhatsAppMessages([m]);
  let turns = 0; const bodies: string[] = [];
  const compose = (async () => { turns++; return { text: "A".repeat(4090) + "\n\n" + "B".repeat(1000), acted: true }; }) as never;
  const deliver = (async (input: { text: string }) => { bodies.push(input.text); return bodies.length === 2 ? retry : sent; }) as never;
  await flushWhatsAppInbox(1, { turn: compose, send: deliver });
  assert.equal((await row(m.messageId)).replyPart, 1);
  assert.equal((await row(m.messageId)).status, "READY");
  await due(m.messageId);
  await flushWhatsAppInbox(1, { turn: compose, send: deliver });
  assert.equal(turns, 1);
  assert.equal(bodies.length, 3);
  assert.equal(bodies[1], bodies[2]);
  assert.equal((await row(m.messageId)).status, "SENT");
});

test("an anonymous discovery failure is retryable, not consumed forever", async () => {
  const m = message(); await enqueueWhatsAppMessages([m]);
  let turns = 0;
  const compose = (async () => { if (++turns === 1) throw new Error("simulated model outage"); return { text: "Found bread", acted: false }; }) as never;
  await flushWhatsAppInbox(1, { turn: compose, send });
  assert.equal((await row(m.messageId)).status, "PENDING");
  await enqueueWhatsAppMessages([m]); await due(m.messageId);
  await flushWhatsAppInbox(1, { turn: compose, send });
  assert.equal(turns, 2);
  assert.equal((await row(m.messageId)).status, "SENT");
});

test("an interrupted consequential turn is reviewed, never executed again", async () => {
  const m = message("UNLINK"); await enqueueWhatsAppMessages([m]);
  await prisma.whatsAppInbox.update({ where: { id: hash(m.messageId) }, data: {
    status: "PROCESSING", safeToRetry: false, attempts: 1,
    leaseToken: "dead-worker", leaseUntil: new Date(Date.now() - 1000),
  } });
  let turns = 0; let answer = "";
  await flushWhatsAppInbox(1, {
    turn: (async () => { turns++; throw new Error("must not run"); }) as never,
    send: (async (input: { text: string }) => { answer = input.text; return sent; }) as never,
  });
  assert.equal(turns, 0); assert.match(answer, /couldn't confirm the result/);
  const receipt = await row(m.messageId);
  assert.equal(receipt.status, "REVIEW"); assert.equal(receipt.reviewRequired, true);
});

test("a consequential exception is not repeated even when it happened after the action", async () => {
  const m = message("CALL"); await enqueueWhatsAppMessages([m]); let actions = 0;
  await flushWhatsAppInbox(1, { turn: (async () => { actions++; throw new Error("after action"); }) as never, send });
  await enqueueWhatsAppMessages([m]); await flushWhatsAppInbox(1, { turn, send });
  assert.equal(actions, 1); assert.equal((await row(m.messageId)).status, "REVIEW");
});

test("later messages cannot overtake a leased or delayed predecessor on another instance", async () => {
  const first = message("bread"); const second = message("and milk", first.from); const other = message("eggs");
  await enqueueWhatsAppMessages([first, second, other]);
  const order: string[] = []; let unlock!: () => void; let started!: () => void;
  const entered = new Promise<void>((resolve) => { started = resolve; });
  const hold = new Promise<void>((resolve) => { unlock = resolve; });
  const compose = (async (m: { text: string }) => {
    order.push(m.text); if (m.text === "bread") { started(); await hold; }
    return { text: "Found it", acted: false };
  }) as never;
  const worker = flushWhatsAppInbox(1, { turn: compose, send });
  await entered;
  try {
    await flushWhatsAppInbox(3, { turn: compose, send });
    assert.deepEqual(order, ["bread", "eggs"]);
  } finally { unlock(); await worker; }
  await flushWhatsAppInbox(1, { turn: compose, send });
  assert.deepEqual(order, ["bread", "eggs", "and milk"]);
});

test("expired free-form replies are cleared without a provider send", async () => {
  const m = message(); m.timestamp -= 86_401;
  await enqueueWhatsAppMessages([m]); let sends = 0;
  await flushWhatsAppInbox(1, { turn, send: (async () => { sends++; return sent; }) as never });
  assert.equal(sends, 0);
  const receipt = await row(m.messageId);
  assert.equal(receipt.status, "EXPIRED"); assert.equal(receipt.payload, null); assert.equal(receipt.phone, null);
});

test("retention cleanup still runs when the messaging token is disabled", async () => {
  const m = message(); m.timestamp -= 86_401;
  await enqueueWhatsAppMessages([m]); delete process.env.WHATSAPP_ACCESS_TOKEN;
  try {
    const result = await flushWhatsAppInbox(1, { turn, send });
    assert.equal(result.configured, false);
    assert.equal((await row(m.messageId)).payload, null);
  } finally { process.env.WHATSAPP_ACCESS_TOKEN = "ci-token"; }
});

test("permanent provider failures stop retrying and purge personal payloads", async () => {
  const m = message(); await enqueueWhatsAppMessages([m]);
  await flushWhatsAppInbox(1, { turn, send: (async () => refuse) as never });
  const receipt = await row(m.messageId);
  assert.equal(receipt.status, "FAILED"); assert.equal(receipt.payload, null); assert.equal(receipt.reply, null);
});

test("a stale holder cannot send or overwrite a newer lease", async () => {
  const m = message(); await enqueueWhatsAppMessages([m]); let sends = 0;
  await flushWhatsAppInbox(1, {
    turn: (async () => {
      await prisma.whatsAppInbox.update({ where: { id: hash(m.messageId) }, data: { leaseToken: "new-holder" } });
      return { text: "Found bread", acted: false };
    }) as never,
    send: (async () => { sends++; return sent; }) as never,
  });
  assert.equal(sends, 0); assert.equal((await row(m.messageId)).leaseToken, "new-holder");
  // Finish the deliberately interrupted fixture so it cannot block another test.
  await prisma.whatsAppInbox.update({ where: { id: hash(m.messageId) }, data: { status: "FAILED" } });
});

test("a fast-path heartbeat cannot impersonate the scheduled recovery worker", async () => {
  await prisma.opsHeartbeat.deleteMany({ where: { name: "whatsapp-recovery" } });
  const health = await whatsappQueueHealth();
  assert.equal(health.workerStalled, true); assert.equal(health.workerLastRanAt, null);
  process.env.CRON_SECRET = "ci-cron";
  const response = await recovery(new Request("https://nowww.example/api/cron/whatsapp", {
    headers: { authorization: "Bearer ci-cron" },
  }));
  assert.equal(response.status, 200);
  assert.equal((await whatsappQueueHealth()).workerStalled, false);
});
