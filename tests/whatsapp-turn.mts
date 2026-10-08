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
/** The shared counter, as Postgres would keep it: one row per key. */
let counters: Map<string, number>;

function reset() {
  asked = [];
  counters = new Map();
  threads = [];
  users = [{ id: "u1", phone: "+27821234567", email: "a@b.invalid", name: "Ann", role: "USER", supabaseId: null }];
  proofs = [];
  invoked = [];
  toolResult = { ok: true, data: {} };
}

Object.assign(globalThis, {
  prisma: {
    // consumeShared's single upsert: the key is its first value.
    $queryRaw: async (_sql: TemplateStringsArray, key: string) => {
      counters.set(key, (counters.get(key) ?? 0) + 1);
      return [{ count: counters.get(key), windowEnd: new Date(Date.now() + 86_400_000) }];
    },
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

test("a durable discovery retry preserves the prior meal context after a failed answer", async () => {
  reset();
  await handleWhatsAppTurn(msg("bobotie for 6", "wamid.before"), registry, ask);
  const followup = msg("make it for 10", "wamid.failed");
  await assert.rejects(handleWhatsAppTurn(followup, registry,
    (async () => { throw new Error("temporary model failure"); }) as never, { durableInbox: true }));
  assert.equal(threads[0].lastMessageId, "wamid.before");
  await handleWhatsAppTurn(followup, registry, ask, { durableInbox: true });
  assert.deepEqual((asked.at(-1) as { history: string[] }).history, ["bobotie for 6"]);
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
  assert.match(reply.text, /\/agent\/review\?proposal=[a-f0-9]{64}/);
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

test("a retry of an earlier message is not answered again, even after a newer one", async () => {
  reset();
  // Meta retries with backoff, so its second attempt at "bread" can land after
  // "milk". Comparing with the latest id alone answered it twice.
  const first = await handleWhatsAppTurn(msg("bread", "wamid.r1"), registry, ask);
  await handleWhatsAppTurn(msg("milk", "wamid.r2"), registry, ask);
  const retry = await handleWhatsAppTurn(msg("bread", "wamid.r1"), registry, ask);
  assert.notEqual(first.text, "");
  assert.equal(retry.text, "", "a retried message was answered a second time");
  assert.equal(asked.length, 2);
});

test("two deliveries of one message racing each other are answered once", async () => {
  reset();
  const replies = await Promise.all([
    handleWhatsAppTurn(msg("bread", "wamid.race"), registry, ask),
    handleWhatsAppTurn(msg("bread", "wamid.race"), registry, ask),
  ]);
  assert.equal(replies.filter((r) => r.text).length, 1, "a duplicate delivery was answered twice");
  assert.equal(asked.length, 1);
});

test("a follow-up reaches Noah with the message it follows, so 'make it for 10' changes the meal", async () => {
  reset();
  await handleWhatsAppTurn(msg("how do I make bobotie for 6", "wamid.m1"), registry, ask);
  await handleWhatsAppTurn(msg("make it for 10", "wamid.m2"), registry, ask);
  const followUp = asked[1] as { message: string; history: string[] };
  assert.deepEqual(followUp.history, ["how do I make bobotie for 6"], "the follow-up arrived without what it follows");
  // And the shared engine then reads it as the same meal for ten.
  const { readMealFollowUp } = await import("../lib/meal-plans");
  assert.equal(readMealFollowUp(followUp.message, followUp.history)?.people, 10);
  assert.equal(JSON.stringify(asked).includes("821234567"), false, "the phone number reached Noah");
});

test("Noah retains bounded user messages and expires an inactive conversation", async () => {
  reset();
  await handleWhatsAppTurn(msg("bobotie for 6", "wamid.o1"), registry, ask);
  await handleWhatsAppTurn(msg("x".repeat(1000), "wamid.o2"), registry, ask);
  const kept = (threads[0].flow as { said: string }).said;
  assert.equal(kept.length, 1000, "the web-compatible message was shortened");
  assert.deepEqual((threads[0].flow as { history: string[] }).history, ["bobotie for 6", "x".repeat(1000)]);
  threads[0].flowAt = new Date(Date.now() - 31 * 60_000);
  await handleWhatsAppTurn(msg("make it for 10", "wamid.o3"), registry, ask);
  assert.deepEqual((asked[2] as { history: string[] }).history, [], "a conversation from half an hour ago was followed on from");
});

test("a request that starts with ok or no is still a request when nothing is waiting", async () => {
  reset();
  for (const [i, text] of ["ok, bread and milk please", "no onions, just mince", "sure, a ride to the airport"].entries()) {
    const reply = await handleWhatsAppTurn(msg(text, `wamid.y${i}`), registry, ask);
    assert.doesNotMatch(reply.text, /nothing waiting for a yes or no/, text);
  }
  assert.equal(asked.length, 3);
  const bare = await handleWhatsAppTurn(msg("Okay thanks", "wamid.y9"), registry, ask);
  assert.match(bare.text, /nothing waiting for a yes or no/);
});

test("a voice note is answered, with the emergency numbers, and not sent to Noah", async () => {
  reset();
  const note = (id: string) => ({ ...msg("", id), unreadable: "voice note" as const });
  const reply = await handleWhatsAppTurn(note("wamid.v1"), registry, ask);
  assert.match(reply.text, /couldn't open that voice note/);
  assert.match(reply.text, /10111/, "a voice note was answered without the emergency numbers");
  assert.equal(asked.length, 0);
  // A run of photos gets one notice, not one each.
  const again = await handleWhatsAppTurn(note("wamid.v2"), registry, ask);
  assert.equal(again.text, "");
});

test("the message allowance is counted in the shared store, by a hash of the number", async () => {
  // In-process counters reset whenever a delivery lands on another server
  // instance, so a flood (or a link-code guesser) could start again at zero.
  reset();
  await handleWhatsAppTurn(msg("bread", "wamid.shared-1"), ask);
  const keys = [...counters.keys()].filter((k) => k.startsWith("whatsapp:"));
  assert.equal(keys.length, 1, "the allowance is not in the shared counter");
  assert.ok(!keys[0].includes(NUMBER), "a counter row holds the phone number");
  // Another instance has already used up this number's allowance.
  counters.set(keys[0], 10_000);
  const turn = await handleWhatsAppTurn(msg("milk", "wamid.shared-2"), ask);
  assert.match(turn.text, /faster than I can answer/);
  assert.ok([...counters.keys()].every((k) => !k.includes(NUMBER)), "no counter key may carry the number");
});
