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

test("an unknown number is told how to become known, and can do nothing", async () => {
  reset();
  users = [];
  const reply = await handleWhatsAppTurn(msg("what are my orders"), registry);
  assert.match(reply.text, /don't recognise this number/i);
  assert.equal(invoked.length, 0);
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
  const reply = await handleWhatsAppTurn(msg("yes"), registry);
  assert.equal(invoked.length, 0);
  assert.match(reply.text, /Noah/);
});

test("a heavy message is not answered with a cheerful introduction", async () => {
  reset();
  await verifyNumber();
  const reply = await handleWhatsAppTurn(msg("Where is my order, I have been waiting an hour"), registry);
  assert.doesNotMatch(reply.text, /Hi, I'm Noah/,
    "somebody chasing a late order was introduced to a concierge");
  assert.match(reply.text, /sorry you're still waiting/);
  // The capabilities pitch is noise to somebody whose order never came.
  assert.doesNotMatch(reply.text, /what shops have/);
  // And it must still point at something real.
  assert.match(reply.text, /nowww\.co\.za\/orders/);
  assert.equal(invoked.length, 0, "nothing may run off an unconfirmed complaint");
  assert.equal(reply.acted, false);
});

test("nothing is claimed to have been done about it, because nothing was", async () => {
  reset();
  await verifyNumber();
  const reply = await handleWhatsAppTurn(msg("You charged me twice for last night"), registry);
  assert.match(reply.text, /sorry about that/);
  assert.match(reply.text, /an operator will review the charge/);
  // The lie that would cost the most on a channel that cannot act.
  for (const claim of [/I have logged/i, /I've logged/i, /I have refunded/i,
    /I've refunded/i, /has been refunded/i, /I have escalated/i, /I've escalated/i]) {
    assert.doesNotMatch(reply.text, claim, "a claim that something was done");
  }
  assert.equal(invoked.length, 0);
});

test("a death gets an acknowledgement and no support-desk routing", async () => {
  reset();
  await verifyNumber();
  const reply = await handleWhatsAppTurn(msg("My father passed away, I need catering Saturday"), registry);
  assert.match(reply.text, /sorry for your loss/);
  // There is nothing honest to route a bereavement to, so it is not routed.
  assert.doesNotMatch(reply.text, /support/);
  // They still asked for catering, so the reply still says where to get it.
  assert.match(reply.text, /nowww\.co\.za/);
});

test("the roadmap note is not stapled onto a complaint", async () => {
  // The first version of this change suppressed the capabilities pitch and left
  // the roadmap line, which produced "I'm sorry for your loss. Ordering from
  // here is coming shortly." Every assertion above it passed. Only reading the
  // replies out loud caught it, so the sentence that must not appear is now
  // named here.
  reset();
  await verifyNumber();
  for (const complaint of ["Where is my order, I have been waiting an hour",
    "You charged me twice for last night", "This is unacceptable, the driver was rude"]) {
    const reply = await handleWhatsAppTurn(msg(complaint, "wamid." + complaint.length), registry);
    assert.doesNotMatch(reply.text, /coming shortly/,
      `a roadmap note followed a complaint: ${reply.text}`);
    assert.match(reply.text, /support/, "and it still has to say where to go");
  }
});

test("the verification prompt does not gate being heard", async () => {
  // An unverified number with a billing problem is answered, not asked to prove
  // itself first: the support route does not need them verified, and telling
  // somebody to confirm their identity before acknowledging their complaint is
  // the wrong order of business.
  reset();
  const reply = await handleWhatsAppTurn(msg("You charged me twice"), registry);
  assert.match(reply.text, /an operator will review the charge/);
  assert.doesNotMatch(reply.text, /really you/i);
});

test("an ordinary request still gets the ordinary greeting", async () => {
  reset();
  await verifyNumber();
  const reply = await handleWhatsAppTurn(msg("what can I order near me"), registry);
  assert.match(reply.text, /Hi, I'm Noah/);
  assert.match(reply.text, /what shops have/);
  assert.doesNotMatch(reply.text, /sorry/i);
});

test("an unknown number carrying a complaint is acknowledged before being turned away", async () => {
  reset();
  users = [];
  const reply = await handleWhatsAppTurn(msg("My order never arrived and nobody has replied"), registry);
  assert.doesNotMatch(reply.text, /Hi, I'm Noah/);
  assert.match(reply.text, /sorry/i);
  assert.match(reply.text, /don't recognise this number/i);
});
