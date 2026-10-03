import assert from "node:assert/strict";
import test from "node:test";

/**
 * One turn of a WhatsApp conversation.
 *
 * The order of checks is the design, and each of these guards one way it goes
 * wrong: a redelivery confirming an order twice, a model seeing an emergency,
 * a recycled number spending somebody's credit, and a "yes" authorising
 * something other than what was offered.
 */
Object.assign(process.env, { NODE_ENV: "test" });

type Row = Record<string, unknown>;
let threads: Row[];
let users: Row[];
let proofs: Row[];
let invoked: Array<{ tool: unknown; args: unknown; confirmed: boolean; role: string }>;
let toolResult: { ok: boolean; reason?: string; data?: unknown };

function reset() {
  asked = [];
  threads = [];
  users = [{ id: "u1", phone: "+27821234567", email: "a@b.invalid", name: "Ann", role: "USER", supabaseId: null }];
  proofs = [];
  invoked = [];
  toolResult = { ok: true, data: {} };
}

Object.assign(globalThis, {
  prisma: {
    whatsAppThread: {
      findUnique: async ({ where }: { where: Row }) => threads.find((t) => t.phone === where.phone) ?? null,
      upsert: async ({ where, create, update }: { where: Row; create: Row; update: Row }) => {
        const found = threads.find((t) => t.phone === where.phone);
        if (found) { Object.assign(found, update); return found; }
        const row = { ...create }; threads.push(row); return row;
      },
    },
    user: {
      findFirst: async ({ where }: { where: { phone: { in: string[] } } }) =>
        users.find((u) => where.phone.in.includes(String(u.phone))) ?? null,
    },
    opsHeartbeat: {
      findUnique: async ({ where }: { where: Row }) => proofs.find((p) => p.name === where.name) ?? null,
      upsert: async ({ where, create }: { where: Row; create: Row }) => {
        const found = proofs.find((p) => p.name === where.name);
        if (found) return found;
        proofs.push({ ...create }); return create;
      },
    },
  },
});

/**
 * A registry of one, run through the REAL invokeTool. The role gate and the
 * confirmation gate are the things worth testing here, so they are exercised
 * rather than replaced.
 */
const registry = {
  apply_reward_credit: {
    description: "test",
    allowedRoles: ["USER", "VENDOR", "DRIVER", "ADMIN"],
    readOnly: false,
    parse: (args: unknown) => args,
    run: async (args: unknown, ctx: { identity: Row | null; confirmed: boolean }) => {
      invoked.push({
        tool: "apply_reward_credit", args,
        confirmed: ctx.confirmed, role: String(ctx.identity?.role ?? "ANONYMOUS"),
      });
      return toolResult;
    },
  },
} as never;

const { handleWhatsAppTurn, proposeAction } = await import("../lib/messaging/whatsapp-turn");

/**
 * Noah's catalogue answer, recorded rather than run: what matters here is what
 * the turn hands him, and that he is not reached at all when he should not be.
 */
let asked: unknown[] = [];
const ask = (async (input: unknown) => {
  asked.push(input);
  return {
    reply: "I found bread.",
    products: [{ id: "p1", name: "Brown bread", priceCents: 2199, vendorId: "v1", merchant: "Corner Grocer", category: "Grocery", proposalOnly: false, servedHot: false, priceConfirmed: true }],
    actions: [],
  };
}) as never;

const NUMBER = "27821234567";
const msg = (text: string, id = "wamid.1", fromButton = false) => ({
  from: NUMBER, messageId: id, text, fromButton, timestamp: 1700000000,
});

async function verifyNumber() {
  proofs.push({ name: `wa-verified:${NUMBER}`, ranAt: new Date(), detail: { userId: "u1" } });
}

test("a redelivered message is dropped before anything runs", async () => {
  reset();
  threads.push({ phone: NUMBER, lastMessageId: "wamid.7" });
  const reply = await handleWhatsAppTurn(msg("yes", "wamid.7"), registry);
  assert.equal(reply.text, "", "a redelivery is answered with silence, not a second reply");
  assert.equal(reply.acted, false);
  assert.equal(invoked.length, 0, "a redelivered yes confirmed something a second time");
});

test("an emergency is answered before identity is even looked up", async () => {
  reset();
  users = [];  // nobody knows this number
  const reply = await handleWhatsAppTurn(msg("someone is not breathing"), registry);
  assert.match(reply.text, /10177|112|ambulance|emergency/i, reply.text);
  assert.equal(invoked.length, 0, "a tool ran on an emergency message");
  // The notice exists so nobody believes help has been dispatched for them.
  assert.ok(reply.text.split("\n").length > 1, "the actions and notice were dropped");
});

test("anyone can ask Noah what is listed, as they can on the website, and nothing runs", async () => {
  reset();
  users = [];  // an unknown number is the anonymous website visitor
  const reply = await handleWhatsAppTurn(msg("bread please"), registry, ask);
  assert.match(reply.text, /^Hi, I'm Noah from NOWWW\./, "a first message was not introduced");
  assert.match(reply.text, /Brown bread/);
  assert.match(reply.text, /\/merchants\/v1/);
  assert.match(reply.text, /Nothing is ordered until you review it and pay on NOWWW\./);
  assert.equal(invoked.length, 0, "a tool ran on an ordinary request");
  assert.equal(reply.acted, false);
});

test("Noah is given the words and nothing else: not the number, not the account", async () => {
  reset();
  await handleWhatsAppTurn(msg("bread please"), registry, ask);
  assert.deepEqual(asked, [{ message: "bread please", history: [], channel: "whatsapp" }]);
  assert.equal(JSON.stringify(asked).includes("821234567"), false, "the phone number reached Noah");
  assert.equal(JSON.stringify(asked).includes("u1"), false, "the matched account reached Noah");
});

test("the introduction is said once, not on every answer", async () => {
  reset();
  await handleWhatsAppTurn(msg("bread", "wamid.a"), registry, ask);
  const second = await handleWhatsAppTurn(msg("and milk", "wamid.b"), registry, ask);
  assert.doesNotMatch(second.text, /^Hi, I'm Noah/);
  assert.match(second.text, /^I found bread\./);
});

test("hello is answered with what Noah can and cannot do, without searching", async () => {
  reset();
  for (const hello of ["hi", "Hello Noah!", "howzit", "Good morning", "what can you do?"]) {
    const reply = await handleWhatsAppTurn(msg(hello, `wamid.${hello}`), registry, ask);
    assert.match(reply.text, /can't take payment in WhatsApp/, hello);
    assert.match(reply.text, /can't search the web/, hello);
  }
  assert.equal(asked.length, 0, "a greeting was sent to the catalogue");
});

test("a sentence that merely starts with hello is still a request", async () => {
  reset();
  await handleWhatsAppTurn(msg("hi, I need bread and milk"), registry, ask);
  assert.equal(asked.length, 1);
});

test("an emergency never reaches Noah, even from a number he knows", async () => {
  reset();
  const reply = await handleWhatsAppTurn(msg("I need help now"), registry, ask);
  assert.equal(asked.length, 0, "an emergency was sent to the catalogue and the model");
  assert.match(reply.text, /10111|10177|112/);
});

test("a flood is slowed with one notice, and an emergency is still answered straight away", async () => {
  reset();
  const flood = (text: string, i: number) => ({ from: "27829999999", messageId: `wamid.f${i}`, text, fromButton: false, timestamp: 1 });
  let i = 0;
  // The public allowance: 60 a minute without reasoning switched on.
  for (; i < 60; i++) assert.notEqual((await handleWhatsAppTurn(flood("bread", i), registry, ask)).text, "");
  const notice = await handleWhatsAppTurn(flood("bread", i++), registry, ask);
  assert.match(notice.text, /faster than I can answer/);
  assert.match(notice.text, /10111/, "the slow-down notice dropped the emergency numbers");
  const silent = await handleWhatsAppTurn(flood("bread", i++), registry, ask);
  assert.equal(silent.text, "", "the slow-down notice became a flood of its own");

  const help = await handleWhatsAppTurn(flood("someone is not breathing", i++), registry, ask);
  assert.match(help.text, /10177|ambulance/i, "somebody in danger was told to wait");
});

test("a matched but unverified number is not allowed to confirm anything", async () => {
  reset();
  // The recycled-number case: the phone matches an account, nobody proved it.
  await proposeAction({ phone: NUMBER, tool: "apply_reward_credit", args: { bookingId: "b1" }, summary: "R50 credit" });
  const reply = await handleWhatsAppTurn(msg("yes"), registry);
  assert.equal(invoked.length, 0, "an unverified number spent somebody's credit");
  assert.match(reply.text, /really you/i);
});

test("a verified yes runs exactly what was offered, and nothing else", async () => {
  reset();
  await verifyNumber();
  await proposeAction({ phone: NUMBER, tool: "apply_reward_credit", args: { bookingId: "b1" }, summary: "R50 off your order" });
  const reply = await handleWhatsAppTurn(msg("yes please"), registry);
  assert.equal(invoked.length, 1);
  assert.equal(invoked[0].tool, "apply_reward_credit", "a yes ran something other than the offer");
  assert.deepEqual(invoked[0].args, { bookingId: "b1" });
  assert.equal(invoked[0].confirmed, true);
  assert.match(reply.text, /R50 off your order/);
  assert.equal(reply.acted, true);
});

test("a tapped button confirms, because a tap is unambiguous", async () => {
  reset();
  await verifyNumber();
  await proposeAction({ phone: NUMBER, tool: "apply_reward_credit", args: {}, summary: "done" });
  await handleWhatsAppTurn(msg("Confirm order", "wamid.btn", true), registry);
  assert.equal(invoked.length, 1);
});

test("no cancels, and the offer cannot then be confirmed by a later yes", async () => {
  reset();
  await verifyNumber();
  await proposeAction({ phone: NUMBER, tool: "apply_reward_credit", args: {}, summary: "x" });
  const declined = await handleWhatsAppTurn(msg("no", "wamid.a"), registry);
  assert.match(declined.text, /cancelled/i);
  assert.equal(invoked.length, 0);

  const later = await handleWhatsAppTurn(msg("yes", "wamid.b"), registry);
  assert.equal(invoked.length, 0, "a cancelled offer was resurrected by a later yes");
  assert.doesNotMatch(later.text, /^Done/);
});

test("a stale offer is not confirmable", async () => {
  reset();
  await verifyNumber();
  threads.push({
    phone: NUMBER, lastMessageId: "old", pendingTool: "apply_reward_credit",
    pendingArgs: {}, pendingSummary: "x",
    // Older than the window: somebody scrolling back and typing yes must not
    // trigger something offered an hour ago.
    pendingAt: new Date(Date.now() - 60 * 60_000),
  });
  await handleWhatsAppTurn(msg("yes", "wamid.new"), registry);
  assert.equal(invoked.length, 0);
});

test("a refused tool is reported honestly rather than as success", async () => {
  reset();
  await verifyNumber();
  toolResult = { ok: false, reason: "That order is already paid." };
  await proposeAction({ phone: NUMBER, tool: "apply_reward_credit", args: {}, summary: "x" });
  const reply = await handleWhatsAppTurn(msg("yes"), registry);
  assert.match(reply.text, /didn't go through: That order is already paid/);
  assert.equal(reply.acted, false);
});

test("a yes with nothing pending does not invent something to confirm", async () => {
  reset();
  await verifyNumber();
  const reply = await handleWhatsAppTurn(msg("yes"), registry, ask);
  assert.equal(invoked.length, 0);
  assert.equal(asked.length, 0, "a bare yes was searched for as a product");
  assert.match(reply.text, /nothing waiting for a yes or no/);
  assert.doesNotMatch(reply.text, /^Done/);
});
