import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

// Intentionally fail, rather than silently skip, when the dedicated database
// is absent. Never point this suite at a staging or production database.
const databaseUrl = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated integration database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname), "Only a local disposable database is allowed");
assert.equal(databaseUrl.pathname, "/nowww_ci", "Integration database must be named nowww_ci");

// The route tests prove the rules with a double. This proves the same journey
// through real SQL: the unique key that keeps one conversation per
// relationship, the transaction around creating it, and the projection the
// handlers actually ask Postgres for.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

const { prisma } = await import("../../lib/prisma");
const chat = await import("../../app/api/chat/route");
const thread = await import("../../app/api/chat/messages/route");
const recovery = await import("../../lib/recovery");
const report = await import("../../app/api/chat/report/route");

const run = randomUUID().slice(0, 8);
const id = (name: string) => `chat-${run}-${name}`;

const request = (actor: string, body?: Record<string, unknown>, url = "https://nowww.invalid/api/chat", method = body ? "POST" : "GET") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json", "x-nowww-user-id": actor },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const send = (actor: string, body: Record<string, unknown>) => chat.POST(request(actor, body));

before(async () => {
  for (const [key, role] of [["customer", "USER"], ["driverUser", "DRIVER"], ["otherDriverUser", "DRIVER"]] as const) {
    await prisma.user.create({ data: {
      id: id(key), name: key, email: `${id(key)}@example.invalid`, phone: id(key), role,
    } });
  }
  await prisma.driver.create({ data: {
    id: id("driver"), userId: id("driverUser"), vehicle: "Hatchback",
    status: "BUSY", approvalStatus: "APPROVED",
  } });
  await prisma.driver.create({ data: {
    id: id("otherDriver"), userId: id("otherDriverUser"), vehicle: "Bakkie",
    status: "ONLINE", approvalStatus: "APPROVED",
  } });
  await prisma.booking.create({ data: {
    id: id("booking"), userId: id("customer"), type: "GROCERY", status: "ASSIGNED",
    paymentStatus: "PAID", driverId: id("driver"), fulfillment: "delivery",
    total: 129.99, totalCents: 12999,
  } });
});

after(async () => {
  try {
    await prisma.supportCase.deleteMany({ where: { bookingId: id("booking") } });
    await prisma.booking.deleteMany({ where: { id: id("booking") } });
    await prisma.driver.deleteMany({ where: { id: { in: [id("driver"), id("otherDriver")] } } });
    await prisma.user.deleteMany({ where: { id: { in: [id("customer"), id("driverUser"), id("otherDriverUser")] } } });
  } finally {
    await prisma.$disconnect();
  }
});

test("a customer and their General hold one conversation through real SQL", async () => {
  const first = await send(id("customer"), {
    bookingId: id("booking"), channel: "CUSTOMER_DRIVER", body: "I am at the blue gate",
  });
  assert.equal(first.status, 200);
  const { conversationId } = await first.json();

  const reply = await send(id("driverUser"), {
    bookingId: id("booking"), channel: "CUSTOMER_DRIVER", body: "Two minutes away",
  });
  assert.equal(reply.status, 200);

  const page = await thread.GET(request(id("customer"), undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversationId}`));
  assert.equal(page.status, 200);
  const history = await page.json();
  assert.deepEqual(history.messages.map((m: { body: string }) => m.body),
    ["I am at the blue gate", "Two minutes away"]);

  const stored = await prisma.conversation.count({ where: { bookingId: id("booking") } });
  assert.equal(stored, 1, "one relationship, one conversation");
});

test("messages sent at the same moment cannot open two conversations", async () => {
  await prisma.chatMessage.deleteMany({ where: { conversation: { bookingId: id("booking") } } });
  await prisma.conversation.deleteMany({ where: { bookingId: id("booking") } });

  // Six at once, from both sides, racing conversation creation. The unique key
  // on the relationship is what has to hold here, not the application.
  const outcomes = await Promise.allSettled([
    ...Array.from({ length: 3 }, (_, i) =>
      send(id("customer"), { bookingId: id("booking"), channel: "CUSTOMER_DRIVER", body: `customer ${i}` })),
    ...Array.from({ length: 3 }, (_, i) =>
      send(id("driverUser"), { bookingId: id("booking"), channel: "CUSTOMER_DRIVER", body: `general ${i}` })),
  ]);

  const accepted = outcomes.filter((o) => o.status === "fulfilled" && o.value.status === 200).length;
  assert.ok(accepted >= 1, "at least one message should be accepted");

  const conversations = await prisma.conversation.findMany({ where: { bookingId: id("booking") } });
  assert.equal(conversations.length, 1, "a race must not split the conversation in two");

  const messages = await prisma.chatMessage.count({ where: { conversationId: conversations[0].id } });
  assert.equal(messages, accepted, "every accepted message is stored exactly once");
});

test("a General who loses the job loses the conversation on their next call", async () => {
  const conversation = await prisma.conversation.findFirstOrThrow({ where: { bookingId: id("booking") } });

  const before = await thread.GET(request(id("driverUser"), undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversation.id}`));
  assert.equal(before.status, 200);

  await prisma.booking.update({ where: { id: id("booking") }, data: { driverId: id("otherDriver") } });

  const after = await thread.GET(request(id("driverUser"), undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversation.id}`));
  assert.equal(after.status, 404, "the id they still hold stops working");

  // And the General who now has the job starts a conversation of their own,
  // rather than inheriting what the customer said to the last one.
  const taken = await send(id("otherDriverUser"), {
    bookingId: id("booking"), channel: "CUSTOMER_DRIVER", body: "On my way",
  });
  assert.equal(taken.status, 200);
  const all = await prisma.conversation.findMany({
    where: { bookingId: id("booking") },
    include: { messages: { select: { body: true } } },
  });
  assert.equal(all.length, 2);
  const theirs = all.find((row) => row.counterpartId === id("otherDriverUser"))!;
  assert.deepEqual(theirs.messages.map((m) => m.body), ["On my way"]);
});

test("a phone number never reaches the database", async () => {
  const response = await send(id("customer"), {
    bookingId: id("booking"), channel: "CUSTOMER_DRIVER", body: "ring 082 111 1101",
  });
  assert.equal(response.status, 200);
  const stored = await prisma.chatMessage.findFirstOrThrow({
    where: { conversation: { bookingId: id("booking") }, authorId: id("customer") },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(stored.redacted, true);
  assert.ok(!stored.body.includes("082 111 1101"));
  assert.ok(!stored.body.includes("0821111101"));
});

test("the sweep closes a finished conversation and later deletes it with its messages", async () => {
  const conversation = await prisma.conversation.findFirstOrThrow({
    where: { bookingId: id("booking"), counterpartId: id("otherDriverUser") },
  });
  const before = await prisma.chatMessage.count({ where: { conversationId: conversation.id } });
  assert.ok(before > 0, "the conversation should have something in it to delete");

  // Still live: the sweep must leave it alone.
  assert.deepEqual(await recovery.closeAndPruneChat(), { closed: 0, deleted: 0 });
  assert.equal((await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })).status, "OPEN");

  // Finished, and past the support window.
  await prisma.booking.update({
    where: { id: id("booking") },
    data: { status: "COMPLETED", lifecycleUpdatedAt: new Date(Date.now() - 24 * 60 * 60_000) },
  });

  const closing = await recovery.closeAndPruneChat();
  assert.ok(closing.closed >= 1);
  assert.equal(closing.deleted, 0, "closing is not deleting: the record stays for the retention period");
  const closedRow = await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
  assert.equal(closedRow.status, "CLOSED");
  assert.match(closedRow.closeReason ?? "", /completed/);
  assert.equal(await prisma.chatMessage.count({ where: { conversationId: conversation.id } }), before);

  // Running it again changes nothing: closing a closed conversation is a no-op.
  assert.equal((await recovery.closeAndPruneChat()).closed, 0);

  // Past retention. The messages have to go with the conversation, which is the
  // database's cascade doing it rather than the application remembering to.
  await prisma.conversation.updateMany({
    where: { bookingId: id("booking") },
    data: { closedAt: new Date(Date.now() - 400 * 24 * 60 * 60_000) },
  });
  const pruning = await recovery.closeAndPruneChat();
  assert.ok(pruning.deleted >= 1);
  assert.equal(await prisma.conversation.count({ where: { bookingId: id("booking") } }), 0);
  assert.equal(await prisma.chatMessage.count({ where: { conversationId: conversation.id } }), 0);

  // And the booking itself is untouched: the delivery still happened.
  assert.ok(await prisma.booking.findUnique({ where: { id: id("booking") } }));
});

test("a reported conversation is not deleted while an operator still has the case", async () => {
  // Rebuild a conversation: the retention test above deleted the last one.
  await prisma.booking.update({
    where: { id: id("booking") },
    data: { status: "ASSIGNED", driverId: id("otherDriver"), lifecycleUpdatedAt: new Date() },
  });
  await send(id("customer"), { bookingId: id("booking"), channel: "CUSTOMER_DRIVER", body: "please stop" });

  const filed = await report.POST(new Request("https://nowww.invalid/api/chat/report", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": id("customer") },
    body: JSON.stringify({ bookingId: id("booking"), channel: "CUSTOMER_DRIVER", reason: "HARASSMENT" }),
  }));
  assert.equal(filed.status, 200);
  const { reference } = await filed.json();

  const supportCase = await prisma.supportCase.findFirstOrThrow({ where: { reference } });
  assert.equal(supportCase.category, "SAFETY");
  assert.equal(supportCase.severity, "CRITICAL");

  // Long past retention, and still held: an operator settling a dispute should
  // be able to read what was said around the reported line.
  await prisma.conversation.updateMany({
    where: { bookingId: id("booking") },
    data: { status: "CLOSED", closedAt: new Date(Date.now() - 400 * 24 * 60 * 60_000) },
  });
  assert.equal((await recovery.closeAndPruneChat()).deleted, 0);
  assert.ok(await prisma.conversation.count({ where: { bookingId: id("booking") } }) > 0);

  // Once the case is closed, normal retention applies again.
  await prisma.supportCase.update({ where: { id: supportCase.id }, data: { status: "RESOLVED" } });
  assert.ok((await recovery.closeAndPruneChat()).deleted >= 1);
  assert.equal(await prisma.conversation.count({ where: { bookingId: id("booking") } }), 0);

  // The case outlives the conversation, with the words still in it.
  const kept = await prisma.supportCase.findUniqueOrThrow({
    where: { id: supportCase.id },
    include: { messages: { select: { body: true } } },
  });
  assert.match(kept.messages[0].body, /please stop/);
});
