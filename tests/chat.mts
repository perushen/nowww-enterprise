import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

/**
 * Isolated: no database, no push service. What this suite is for is the two
 * things chat can get catastrophically wrong — letting the wrong person read a
 * conversation, and helping someone move a customer off the platform — plus the
 * lifecycle rules that decide when a thread exists at all.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  NOWWW_CHAT_SUPPORT_WINDOW_MINUTES: "30",
  NOWWW_CHAT_TYPING_SECONDS: "8",
  NOWWW_CHAT_RETENTION_DAYS: "90",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
delete process.env.NOWWW_CHAT_ATTACHMENTS;

type Row = Record<string, unknown>;

const { resetRateLimits } = await import("../lib/rate-limit");

const users: Record<string, Row> = {
  customer: { id: "customer", email: "cust@test.invalid", name: "Thandi Mokoena", phone: "+27821111111", role: "USER" },
  stranger: { id: "stranger", email: "nosy@test.invalid", name: "Nosy Parker", phone: "+27821111112", role: "USER" },
  merchantUser: { id: "merchantUser", email: "shop@test.invalid", name: "Shop Owner", phone: "+27821111113", role: "VENDOR" },
  driverUser: { id: "driverUser", email: "gen@test.invalid", name: "Sipho Ndlovu", phone: "+27821111114", role: "DRIVER" },
  driverTwoUser: { id: "driverTwoUser", email: "gen2@test.invalid", name: "Ayanda Khumalo", phone: "+27821111115", role: "DRIVER" },
  operator: { id: "operator", email: "ops@test.invalid", name: "Operator", phone: "+27821111116", role: "ADMIN" },
};

let conversations: Row[];
let participants: Row[];
let messages: Row[];
let events: Row[];
let notifications: Row[];
let cases: Row[];
let booking: Row;
let seq: number;

function newBooking(overrides: Row = {}): Row {
  return {
    id: "order", userId: "customer", status: "ASSIGNED", paymentStatus: "PAID",
    type: "GROCERY", fulfillment: "delivery",
    vendorId: "store", driverId: "driver",
    user: { name: "Thandi Mokoena" },
    vendor: { userId: "merchantUser", businessName: "Umhlanga Fresh" },
    driver: { userId: "driverUser", user: { name: "Sipho Ndlovu" } },
    ...overrides,
  };
}

function reset() {
  resetRateLimits();
  conversations = [];
  participants = [];
  messages = [];
  events = [];
  notifications = [];
  cases = [];
  seq = 0;
  booking = newBooking();
}
reset();

function id(prefix: string) {
  seq += 1;
  return `${prefix}${seq}`;
}

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Row[]).some(clause => matches(row, clause));
    if (value === undefined) return true;
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      if ("not" in op) return op.not === null ? row[key] !== null : row[key] !== op.not;
      if ("gte" in op || "gt" in op || "lt" in op || "lte" in op) {
        const actual = row[key] as Date | null;
        if (!actual) return false;
        if ("gte" in op && actual.getTime() < (op.gte as Date).getTime()) return false;
        if ("gt" in op && actual.getTime() <= (op.gt as Date).getTime()) return false;
        if ("lt" in op && actual.getTime() >= (op.lt as Date).getTime()) return false;
        if ("lte" in op && actual.getTime() > (op.lte as Date).getTime()) return false;
        return true;
      }
      return true;
    }
    return row[key] === value;
  });
}

/**
 * Ordered the way the handlers ask for it: by time, then by id.
 *
 * Insertion order stands in for the id, since ids here are allocated in
 * sequence. Without the tiebreak two messages written in the same millisecond
 * order arbitrarily — in this fake and in Postgres alike.
 */
const sortByCreated = (rows: Row[], desc = false) => {
  const index = new Map(messages.map((m, i) => [m, i]));
  return rows.slice().sort((a, b) => {
    const byTime = (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime();
    const diff = byTime !== 0 ? byTime : (index.get(a) ?? 0) - (index.get(b) ?? 0);
    return desc ? -diff : diff;
  });
};

Object.assign(globalThis, {
  prisma: {
    $queryRaw: async () => [],
    $transaction: async <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>) => {
      const snapshot = structuredClone({ conversations, participants, messages, notifications, events });
      try { return await work((globalThis as unknown as { prisma: Prisma.TransactionClient }).prisma); }
      catch (error) {
        ({ conversations, participants, messages, notifications, events } = snapshot);
        throw error;
      }
    },
    user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null },
    booking: {
      findUnique: async ({ where }: { where: Row }) =>
        where.id === booking.id ? structuredClone(booking) : null,
    },
    conversation: {
      findUnique: async ({ where, include, select }: { where: Row; include?: Row; select?: Row }) => {
        const pair = where.bookingId_kind as Row | undefined;
        const row = pair
          ? conversations.find((c) => c.bookingId === pair.bookingId && c.kind === pair.kind)
          : conversations.find((c) => c.id === where.id);
        if (!row) return null;
        return hydrate(row, include ?? select);
      },
      findMany: async ({ where, select, take }: { where?: Row; select?: Row; take?: number }) => {
        const rows = conversations.filter((c) => !where || matches(c, where));
        const limited = take ? rows.slice(0, take) : rows;
        return limited.map((row) => hydrate(row, select));
      },
      create: async ({ data, include }: { data: Row; include?: Row }) => {
        const nested = (data.participants as { create?: Row[] } | undefined)?.create ?? [];
        // The unique pair is the whole point of idempotent opening, so the fake
        // enforces it rather than quietly allowing two threads.
        if (conversations.some((c) => c.bookingId === data.bookingId && c.kind === data.kind)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const row: Row = {
          id: id("conv"), status: "OPEN", closesAt: null, closedAt: null,
          closedReason: null, lastMessageAt: null, flaggedAt: null,
          createdAt: new Date(), ...data,
        };
        delete row.participants;
        conversations.push(row);
        for (const member of nested) {
          participants.push({
            id: id("part"), conversationId: row.id, joinedAt: new Date(),
            lastReadAt: null, lastSeenAt: null, typingUntil: null,
            muted: false, blockedAt: null, leftAt: null, ...member,
          });
        }
        return hydrate(row, include);
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = conversations.find((c) => c.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = conversations.filter((c) => matches(c, where));
        hit.forEach((c) => Object.assign(c, data));
        return { count: hit.length };
      },
    },
    conversationParticipant: {
      findMany: async ({ where, include }: { where: Row; include?: Row }) => {
        const rows = participants.filter((p) => matches(p, where));
        if (!include?.conversation) return rows;
        return rows.map((p) => ({
          ...p,
          conversation: hydrate(conversations.find((c) => c.id === p.conversationId)!, {
            participants: true, booking: true, messages: { orderBy: { createdAt: "desc" }, take: 1 },
          }),
        }));
      },
      findFirst: async ({ where }: { where: Row }) => participants.find((p) => matches(p, where)) ?? null,
      create: async ({ data }: { data: Row }) => {
        const row: Row = {
          id: id("part"), joinedAt: new Date(), lastReadAt: null, lastSeenAt: null,
          typingUntil: null, muted: false, blockedAt: null, leftAt: null, ...data,
        };
        participants.push(row);
        return row;
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = participants.find((p) => p.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    message: {
      findUnique: async ({ where }: { where: Row }) => messages.find(m => matches(m, where)) ?? null,
      create: async ({ data }: { data: Row }) => {
        const row: Row = { id: id("msg"), redacted: false, kind: "TEXT", senderId: null, createdAt: new Date(), ...data };
        messages.push(row);
        return row;
      },
      findMany: async (
        { where, orderBy, take, select, cursor, skip }:
        { where: Row; orderBy?: Row | Row[]; take?: number; select?: Row; cursor?: Row; skip?: number },
      ) => {
        const first = Array.isArray(orderBy) ? orderBy[0] : orderBy;
        const desc = (first as { createdAt?: string } | undefined)?.createdAt === "desc";
        let rows = sortByCreated(messages.filter((m) => matches(m, where)), desc);
        // Keyset pagination the way Prisma does it: find the cursor row in the
        // ordered result and continue from just after it.
        if (cursor) {
          const at = rows.findIndex((m) => m.id === cursor.id);
          rows = at === -1 ? [] : rows.slice(at + (skip ?? 0));
        }
        if (take) rows = rows.slice(0, take);
        void select;
        return rows;
      },
      findFirst: async ({ where }: { where: Row }) => messages.find((m) => matches(m, where)) ?? null,
      count: async ({ where }: { where: Row }) => messages.filter((m) => matches(m, where)).length,
    },
    supportCase: {
      create: async ({ data }: { data: Row }) => {
        const row: Row = { id: id("case"), status: "OPEN", createdAt: new Date(), ...data };
        delete row.messages;
        cases.push(row);
        return row;
      },
    },
    bookingEvent: { create: async ({ data }: { data: Row }) => { events.push(data); return data; } },
    notification: {
      upsert: async ({ where, create }: { where: Row; create: Row }) => {
        const existing = notifications.find(n => matches(n, where));
        if (existing) return existing;
        notifications.push(create); return create;
      },
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
    pushDevice: { findMany: async () => [] },
    notificationDelivery: { createMany: async () => ({ count: 0 }) },
  },
});

/**
 * Stand in for `include` and for `select`.
 *
 * The operator surfaces ask for a `_count` and for nested selects, and a fake
 * that ignored them would let a handler that crashes on real Prisma output pass
 * here.
 */
function hydrate(row: Row, spec?: Row) {
  if (!spec) return row;
  const out: Row = { ...row };
  if (spec.participants) out.participants = participants.filter((p) => p.conversationId === row.id);
  if (spec.booking) out.booking = structuredClone(booking);
  if (spec.messages) {
    const shape = spec.messages as { orderBy?: Row; take?: number };
    const desc = (shape.orderBy as { createdAt?: string } | undefined)?.createdAt === "desc";
    let rows = sortByCreated(messages.filter((m) => m.conversationId === row.id), desc);
    if (shape.take) rows = rows.slice(0, shape.take);
    out.messages = rows;
  }
  if (spec._count) {
    out._count = { messages: messages.filter((m) => m.conversationId === row.id).length };
  }
  return out;
}

const inbox = await import("../app/api/chat/route");
const thread = await import("../app/api/chat/[id]/route");
const report = await import("../app/api/chat/[id]/report/route");
const adminList = await import("../app/api/admin/chat/route");
const adminRead = await import("../app/api/admin/chat/[id]/route");
const { redactContactDetails, presenceBucket, joinFloor, CANNED_MESSAGES } = await import("../lib/chat");
const lifecycle = await import("../lib/chat-lifecycle");

const req = (actor: string | undefined, body?: Row, method = body ? "POST" : "GET", url = "https://nowww.invalid/api/chat") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const params = (value: string) => ({ params: Promise.resolve({ id: value }) });

async function openThread(actor = "customer", kind = "CUSTOMER_DRIVER") {
  const res = await inbox.POST(req(actor, { bookingId: "order", kind }));
  const data = await res.json();
  return { res, data, id: data.conversation?.id as string };
}

async function send(actor: string, conversationId: string, body: Row) {
  const res = await thread.POST(req(actor, body, "POST"), params(conversationId));
  return { res, data: await res.json() };
}

async function read(actor: string, conversationId: string, query = "") {
  const res = await thread.GET(
    req(actor, undefined, "GET", `https://nowww.invalid/api/chat/${conversationId}${query}`),
    params(conversationId),
  );
  return { res, data: await res.json() };
}

test("an ambiguous send retry returns the original message and one notice", async () => {
  reset(); const { id } = await openThread();
  const payload = { body: "Please call 0821112222", clientMessageId: randomUUID() };
  const first = await send("customer", id, payload);
  const retry = await send("customer", id, payload);
  assert.equal(first.res.status, 201); assert.equal(retry.res.status, 200);
  assert.deepEqual(retry.data, first.data);
  assert.equal(messages.filter(m => m.kind === "TEXT").length, 1);
  assert.equal(notifications.filter(n => n.type === "CHAT_MESSAGE").length, 1);
  assert.equal(events.filter(e => e.event === "CHAT_REDACTED").length, 1);
});

test("a retry key cannot be reused with a different body or message kind", async () => {
  reset(); const { id } = await openThread(); const clientMessageId = randomUUID();
  await send("customer", id, { body: "Hello", clientMessageId });
  assert.equal((await send("customer", id, { body: "Different", clientMessageId })).res.status, 409);
  assert.equal((await send("customer", id, { cannedId: "thanks", clientMessageId })).res.status, 409);
  assert.equal(messages.filter(m => m.kind !== "SYSTEM").length, 1);
});

test("legacy sends remain valid and invalid retry keys are refused", async () => {
  reset(); const { id } = await openThread();
  const first = await send("customer", id, { body: "Hello" });
  const second = await send("customer", id, { body: "Hello" });
  assert.equal(first.res.status, 201); assert.equal(second.res.status, 201);
  assert.notEqual(first.data.message.id, second.data.message.id);
  assert.equal((await send("customer", id, { body: "Hello", clientMessageId: 123 })).res.status, 400);
});

test("a revoked sender cannot use an existing send key as a receipt or read capability", async () => {
  reset(); const { id } = await openThread(); const payload = { body: "Outside", clientMessageId: randomUUID() };
  assert.equal((await send("driverUser", id, payload)).res.status, 201);
  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  assert.equal((await send("driverUser", id, payload)).res.status, 404);
  assert.equal((await read("driverUser", id)).res.status, 404);
  assert.equal((await send("stranger", id, payload)).res.status, 404);
});

test("a returning sender's old retry key cannot bypass their new history floor", async () => {
  reset(); const { id } = await openThread(); const payload = { body: "Outside", clientMessageId: randomUUID() };
  await send("driverUser", id, payload);
  const prior = messages.find(m => m.body === "Outside")!;
  participants.find(p => p.userId === "driverUser")!.joinedAt = new Date((prior.createdAt as Date).getTime() + 1);
  assert.equal((await send("driverUser", id, payload)).res.status, 404);
});

// Production clears the assignment before invoking its post-commit chat hook.
// Restore the fixture afterwards so each test can choose its next assignment.
async function releasedDriverHook() {
  const previous = booking;
  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  await lifecycle.driverLeftChat("order");
  booking = previous;
}

// ---------------------------------------------------------------- who may talk

test("a signed-out caller gets nowhere", async () => {
  reset();
  assert.equal((await inbox.GET(req(undefined))).status, 401);
  assert.equal((await inbox.POST(req(undefined, { bookingId: "order", kind: "CUSTOMER_DRIVER" }))).status, 401);
});

test("a stranger cannot open a thread on someone else's order, and is not told it exists", async () => {
  reset();
  const res = await inbox.POST(req("stranger", { bookingId: "order", kind: "CUSTOMER_DRIVER" }));
  assert.equal(res.status, 404, "404 rather than 403: a 403 confirms the order exists");
  assert.match((await res.json()).error, /not found/i);
});

test("chat does not open before the order is paid", async () => {
  reset();
  booking = newBooking({ paymentStatus: "UNPAID" });
  const { res, data } = await openThread();
  assert.equal(res.status, 409);
  assert.match(data.error, /paid/i);
});

test("customer to General does not open until a General is assigned", async () => {
  reset();
  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  const { res, data } = await openThread();
  assert.equal(res.status, 409);
  assert.match(data.error, /General is assigned/i);

  // The merchant thread is available on the same order, because the store has a
  // paid order to prepare.
  const merchant = await openThread("customer", "CUSTOMER_MERCHANT");
  assert.equal(merchant.res.status, 201);
});

test("an order with no merchant has no merchant to chat to", async () => {
  reset();
  booking = newBooking({ vendorId: null, vendor: null });
  const { res, data } = await openThread("customer", "CUSTOMER_MERCHANT");
  assert.equal(res.status, 409);
  assert.match(data.error, /no merchant/i);
});

test("opening twice yields one thread", async () => {
  reset();
  const first = await openThread();
  assert.equal(first.res.status, 201);
  const second = await openThread();
  assert.equal(second.res.status, 200, "the second call is not a creation");
  assert.equal(second.id, first.id);
  assert.equal(conversations.length, 1);
  // And exactly one opening greeting, not two.
  assert.equal(messages.filter((m) => m.kind === "SYSTEM").length, 1);
});

test("an unknown kind is refused rather than guessed", async () => {
  reset();
  const res = await inbox.POST(req("customer", { bookingId: "order", kind: "CUSTOMER_OPERATOR" }));
  assert.equal(res.status, 400);
});

test("both sides of a real relationship reach the same thread", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const asDriver = await read("driverUser", conversationId);
  assert.equal(asDriver.res.status, 200);
  assert.equal(asDriver.data.me.actorType, "DRIVER");
  assert.equal(asDriver.data.counterpart.displayName, "Thandi", "first name only");

  const asCustomer = await read("customer", conversationId);
  assert.equal(asCustomer.data.counterpart.displayName, "Sipho");
  assert.equal(asCustomer.data.me.actorType, "CUSTOMER");
});

test("a merchant thread shows the trading name, not a person", async () => {
  reset();
  const { id: conversationId } = await openThread("customer", "CUSTOMER_MERCHANT");
  const { data } = await read("customer", conversationId);
  assert.equal(data.counterpart.displayName, "Umhlanga Fresh");
});

test("nothing in a thread response carries a phone number or an email address", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("customer", conversationId, { body: "At the blue gate" });
  const { data } = await read("driverUser", conversationId);
  const serialised = JSON.stringify(data);
  assert.equal(serialised.includes("+2782"), false);
  assert.equal(serialised.includes("@test.invalid"), false);
  assert.equal(serialised.includes("Mokoena"), false, "no surnames either");
});

// ------------------------------------------------------- authority is re-derived

test("a General released from the job loses the thread immediately", async () => {
  reset();
  const { id: conversationId } = await openThread();
  assert.equal((await read("driverUser", conversationId)).res.status, 200);

  // The booking is what says who is party to this. The participant row still
  // exists and must not be enough on its own.
  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  const after = await read("driverUser", conversationId);
  assert.equal(after.res.status, 404);
  assert.equal(participants.some((p) => p.userId === "driverUser"), true, "their row stays for history");

  const stillCustomer = await read("customer", conversationId);
  assert.equal(stillCustomer.res.status, 200, "the customer keeps the thread");
});

test("a replacement General sees the thread from the moment they joined, not before", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("customer", conversationId, { body: "Ring the bell twice please" });

  await releasedDriverHook();
  booking = newBooking({ driverId: "driver2", driver: { userId: "driverTwoUser", user: { name: "Ayanda Khumalo" } } });
  await lifecycle.openDriverChat("order");

  const replacement = await read("driverTwoUser", conversationId);
  assert.equal(replacement.res.status, 200);
  const bodies = (replacement.data.messages as Row[]).map((m) => m.body as string);
  assert.equal(bodies.some((b) => b.includes("Ring the bell")), false, "not their conversation to read");

  const asCustomer = await read("customer", conversationId);
  const customerBodies = (asCustomer.data.messages as Row[]).map((m) => m.body as string);
  assert.equal(customerBodies.some((b) => b.includes("Ring the bell")), true);
  assert.equal(
    customerBodies.some((b) => b.includes("released the job")),
    true,
    "the customer is told why the name changed",
  );
});

test("a returning General cannot read messages from their absence or retain old presence", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const first = participants.find(p => p.userId === "driverUser")!;
  first.lastReadAt = new Date(); first.lastSeenAt = new Date();
  first.typingUntil = new Date(Date.now() + 60_000);
  await releasedDriverHook();
  booking = newBooking({ driverId: "driver2", driver: { userId: "driverTwoUser", user: { name: "Ayanda Khumalo" } } });
  await lifecycle.openDriverChat("order");
  await send("customer", conversationId, { body: "PRIVATE MESSAGE FOR REPLACEMENT" });
  await releasedDriverHook();
  // Put the last message exactly on the return boundary, to prove the new floor
  // excludes even same-millisecond history rather than relying on elapsed time.
  const privateMessage = messages.find(m => m.body === "PRIVATE MESSAGE FOR REPLACEMENT")!;
  const boundary = new Date(Date.now());
  privateMessage.createdAt = boundary;
  conversations[0].lastMessageAt = boundary;
  booking = newBooking();
  await lifecycle.openDriverChat("order");
  const returning = await read("driverUser", conversationId);
  assert.equal(returning.res.status, 200);
  assert.equal(returning.data.messages.some((m: Row) => m.body === "PRIVATE MESSAGE FOR REPLACEMENT"), false);
  assert.ok((first.joinedAt as Date) > boundary);
  assert.equal(first.lastReadAt, null);
  assert.equal(first.typingUntil, null);
  const customer = await read("customer", conversationId);
  assert.equal(customer.data.messages.some((m: Row) => m.body === "PRIVATE MESSAGE FOR REPLACEMENT"), true, "The customer keeps their own history");
  // The return itself must not manufacture presence; the GET above is the
  // explicit presence update, so check a second return before another read.
  await releasedDriverHook();
  await lifecycle.openDriverChat("order");
  assert.equal(first.lastSeenAt, null);
});

test("a late joiner's history starts strictly after the thread's last message", () => {
  // The floor is compared with `>=`, so a message written in the same
  // millisecond as the join would otherwise be visible to someone who was not
  // there for it. Asserted on the boundary directly, because reproducing a
  // same-millisecond collision by timing is luck rather than a test.
  const lastMessage = new Date("2026-09-20T10:00:00.000Z");

  // The join happens in the very millisecond the last message landed.
  const collided = joinFloor(lastMessage, lastMessage);
  assert.ok(collided > lastMessage, "the floor must sit after the message, not on it");

  // Later joins are unaffected: the floor is simply when they joined.
  const later = new Date("2026-09-20T10:05:00.000Z");
  assert.equal(joinFloor(lastMessage, later).getTime(), later.getTime());

  // A thread with nothing in it yet has nothing to sit after, so the customer
  // still sees the opening message posted in that same millisecond.
  assert.equal(joinFloor(null, later).getTime(), later.getTime());
});

test("a General cannot post once the booking no longer says they hold it", async () => {
  reset();
  const { id: conversationId } = await openThread();
  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  const { res } = await send("driverUser", conversationId, { body: "still here" });
  assert.equal(res.status, 404);
});

// ------------------------------------------------------------------- redaction

test("contact details and links are removed, and ordinary numbers are not", async () => {
  assert.equal(redactContactDetails("call me on 082 111 2222").redacted, true);
  assert.equal(redactContactDetails("+27 82 111 2222 please").redacted, true);
  assert.equal(redactContactDetails("mail me at sipho@example.com").redacted, true);
  assert.equal(redactContactDetails("see https://pay-now.xyz/abc").redacted, true);
  assert.equal(redactContactDetails("whatsapp: 0821112222").redacted, true);

  // The things a redactor must not eat.
  assert.equal(redactContactDetails("12 Smith Street, unit 4B").redacted, false);
  assert.equal(redactContactDetails("R 1 200.00 for 3 items").redacted, false);
  assert.equal(redactContactDetails("I'll be there at 18:30").redacted, false);
  assert.equal(redactContactDetails("order NW-BCDFGH").redacted, false);
  assert.equal(redactContactDetails("buzzer code 4471").redacted, false);
});

test("the sender is told their message was edited; the recipient is not", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const sent = await send("customer", conversationId, { body: "Rather phone me on 082 111 2222" });
  assert.equal(sent.res.status, 201);
  assert.match(sent.data.notice, /Contact details were removed/);
  assert.equal(sent.data.message.redacted, true);
  assert.match(sent.data.message.body, /\[contact details removed\]/);
  assert.equal(sent.data.message.body.includes("082"), false, "and it is not stored either");

  const recipient = await read("driverUser", conversationId);
  const theirs = (recipient.data.messages as Row[]).find((m) => m.kind === "TEXT")!;
  assert.equal(theirs.redacted, false, "the recipient is not told what was taken out");
  assert.equal(theirs.mine, false);
});

test("an attempt to move off the platform is visible to an operator without quoting it", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("driverUser", conversationId, { body: "easier if you call 0821112222" });
  const redaction = events.find((e) => e.event === "CHAT_REDACTED")!;
  assert.ok(redaction, "the attempt is recorded");
  assert.equal(JSON.stringify(redaction).includes("0821112222"), false, "the trail is not a transcript");
});

// ------------------------------------------------------------ canned and limits

test("quick messages are allow-listed per role", async () => {
  reset();
  const { id: conversationId } = await openThread();

  const ok = await send("customer", conversationId, { cannedId: "at-gate" });
  assert.equal(ok.res.status, 201);
  assert.equal(ok.data.message.kind, "CANNED");
  assert.equal(ok.data.message.body, "Please come to the gate — I'll meet you there.");

  // A merchant line in a customer's mouth would be the app lying on their behalf.
  const wrong = await send("customer", conversationId, { cannedId: "ready" });
  assert.equal(wrong.res.status, 400);
  const invented = await send("customer", conversationId, { cannedId: "refund-me-now" });
  assert.equal(invented.res.status, 400);

  // Every role's list is offered to that role and nobody else.
  const seen = await read("driverUser", conversationId);
  assert.deepEqual(
    (seen.data.canned as Row[]).map((c) => c.id),
    CANNED_MESSAGES.DRIVER.map((c) => c.id),
  );
});

test("an empty or oversized message is refused", async () => {
  reset();
  const { id: conversationId } = await openThread();
  assert.equal((await send("customer", conversationId, { body: "   " })).res.status, 400);
  assert.equal((await send("customer", conversationId, { body: "x".repeat(1001) })).res.status, 400);
});

test("attachments are refused while there is nothing to scan them with", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const { res, data } = await send("customer", conversationId, { body: "here", attachment: { url: "blob:x" } });
  assert.equal(res.status, 415);
  assert.match(data.error, /support case/i);

  const view = await read("customer", conversationId);
  assert.equal(view.data.attachmentsEnabled, false, "and the client is told, rather than guessing");
});

test("messages are rate limited", async () => {
  reset();
  const { id: conversationId } = await openThread();
  let refused = 0;
  for (let i = 0; i < 45; i++) {
    const { res } = await send("customer", conversationId, { body: `line ${i}` });
    if (res.status === 429) refused++;
  }
  assert.ok(refused > 0, "a flood is stopped");
});

// ------------------------------------------------------- receipts and presence

test("reading is an explicit act, and polling is not one", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("customer", conversationId, { body: "At the gate" });

  // The driver polls. That is presence, not a read receipt.
  await read("driverUser", conversationId);
  let asCustomer = await read("customer", conversationId);
  let mine = (asCustomer.data.messages as Row[]).find((m) => m.mine === true && m.kind === "TEXT")!;
  assert.equal(mine.readByThem, false);

  await thread.PATCH(req("driverUser", { action: "read" }, "PATCH"), params(conversationId));
  asCustomer = await read("customer", conversationId);
  mine = (asCustomer.data.messages as Row[]).find((m) => m.mine === true && m.kind === "TEXT")!;
  assert.equal(mine.readByThem, true);
  // A receipt belongs to the sender. The recipient is not told what they read.
  const theirView = await read("driverUser", conversationId);
  const theirs = (theirView.data.messages as Row[]).find((m) => m.mine === false && m.kind === "TEXT")!;
  assert.equal(theirs.readByThem, undefined);
});

test("presence is a bucket, never a timestamp", async () => {
  assert.equal(presenceBucket(null), "away");
  assert.equal(presenceBucket(new Date()), "now");
  assert.equal(presenceBucket(new Date(Date.now() - 5 * 60_000)), "recent");
  assert.equal(presenceBucket(new Date(Date.now() - 60 * 60_000)), "away");

  reset();
  const { id: conversationId } = await openThread();
  await read("driverUser", conversationId);
  const { data } = await read("customer", conversationId);
  assert.equal(data.counterpart.presence, "now");
  assert.equal(JSON.stringify(data.counterpart).includes("lastSeen"), false);
});

test("typing expires on its own", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await thread.PATCH(req("customer", { action: "typing" }, "PATCH"), params(conversationId));
  assert.equal((await read("driverUser", conversationId)).data.counterpart.typing, true);

  // A promise that expires: a client that vanishes mid-sentence cannot leave the
  // other side waiting forever.
  const row = participants.find((p) => p.userId === "customer")!;
  row.typingUntil = new Date(Date.now() - 1000);
  assert.equal((await read("driverUser", conversationId)).data.counterpart.typing, false);
});

test("an unknown action is refused", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const res = await thread.PATCH(req("customer", { action: "delete-everything" }, "PATCH"), params(conversationId));
  assert.equal(res.status, 400);
});

// --------------------------------------------------------------- mute and block

test("muting stops the push and keeps the message", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await thread.PATCH(req("driverUser", { action: "mute" }, "PATCH"), params(conversationId));
  notifications = [];

  const sent = await send("customer", conversationId, { body: "Coming down" });
  assert.equal(sent.res.status, 201);
  assert.equal(notifications.length, 0, "no push");

  const view = await read("driverUser", conversationId);
  assert.equal(
    (view.data.messages as Row[]).some((m) => m.body === "Coming down"),
    true,
    "but it is still in the inbox: muting must not hide what was said",
  );
});

test("a push about a message says that a message arrived and nothing else", async () => {
  reset();
  const { id: conversationId } = await openThread();
  notifications = [];
  await send("customer", conversationId, { body: "The gate code is on the left wall" });
  const pushed = notifications.find((n) => n.type === "CHAT_MESSAGE")!;
  assert.ok(pushed);
  assert.equal(String(pushed.body).includes("gate code"), false, "a lock screen is read by whoever is nearby");
  assert.match(String(pushed.body), /sent a message/);
});

test("blocking closes the thread for both sides and tells an operator", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const res = await thread.PATCH(req("customer", { action: "block" }, "PATCH"), params(conversationId));
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.match(data.notice, /operator/i);

  assert.equal(conversations[0].status, "CLOSED");
  assert.ok(conversations[0].flaggedAt, "an operator can find it");
  assert.ok(events.some((e) => e.event === "CHAT_BLOCKED"));

  assert.equal((await send("customer", conversationId, { body: "hello" })).res.status, 409);
  assert.equal((await send("driverUser", conversationId, { body: "hello" })).res.status, 409);
  // Nothing is announced in the thread: the other person may be on their way here.
  assert.equal(
    messages.some((m) => String(m.body).toLowerCase().includes("block")),
    false,
  );
});

// ------------------------------------------------------------------- reporting

test("a report becomes a support case an operator already has a queue for", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const sent = await send("driverUser", conversationId, { body: "Unacceptable behaviour at the door" });
  const messageId = sent.data.message.id as string;

  const res = await report.POST(
    req("customer", { category: "SAFETY", reason: "He shouted at me and refused to leave.", messageId }, "POST"),
    params(conversationId),
  );
  const data = await res.json();
  assert.equal(res.status, 201);
  assert.equal(data.case.severity, "CRITICAL", "severity is the platform's decision, not the reporter's");
  assert.match(data.safetyNotice, /not an emergency service/i);

  assert.equal(cases.length, 1);
  assert.equal(cases[0].bookingId, "order");
  assert.ok(conversations[0].flaggedAt);

  const recorded = events.find((e) => e.event === "CHAT_REPORTED")!;
  assert.ok(recorded);
  assert.equal(JSON.stringify(recorded).includes("shouted"), false, "the trail keeps the reference, not the words");
  // And the reported person is not told.
  assert.equal(messages.some((m) => String(m.body).includes("report")), false);
});

test("a report needs a reason and a category the platform recognises", async () => {
  reset();
  const { id: conversationId } = await openThread();
  assert.equal(
    (await report.POST(req("customer", { category: "SAFETY", reason: "bad" }, "POST"), params(conversationId))).status,
    400,
  );
  assert.equal(
    (await report.POST(req("customer", { category: "REFUND", reason: "I want my money back now" }, "POST"), params(conversationId))).status,
    400,
  );
});

test("a stranger cannot report a thread they are not in", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const res = await report.POST(
    req("stranger", { category: "OTHER", reason: "I do not like the look of this" }, "POST"),
    params(conversationId),
  );
  assert.equal(res.status, 404);
});

// --------------------------------------------------------------------- closure

test("a finished order keeps its thread for a support window, then closes it", async () => {
  reset();
  const { id: conversationId } = await openThread();
  booking = newBooking({ status: "COMPLETED" });
  await lifecycle.closeChatsForBooking("order", "delivery completed");

  assert.ok(conversations[0].closesAt, "a window, not a slammed door");
  assert.ok(events.some((e) => e.event === "CHAT_CLOSED"));
  assert.equal(
    messages.some((m) => String(m.body).includes("closes")),
    true,
    "and both sides are told when",
  );

  // Inside the window, "you left it at the wrong door" still arrives.
  const inside = await send("customer", conversationId, { body: "You left it at the wrong door" });
  assert.equal(inside.res.status, 201);

  // Outside it, support is the route.
  conversations[0].closesAt = new Date(Date.now() - 1000);
  const outside = await send("customer", conversationId, { body: "and another thing" });
  assert.equal(outside.res.status, 409);
  assert.match(outside.data.error, /support case/i);

  const view = await read("customer", conversationId);
  assert.equal(view.res.status, 200, "still readable");
  assert.equal(view.data.conversation.canPost, false);
});

test("closing twice does not tell people twice", async () => {
  reset();
  await openThread();
  await lifecycle.closeChatsForBooking("order", "delivery completed");
  const first = messages.length;
  await lifecycle.closeChatsForBooking("order", "delivery completed");
  assert.equal(messages.length, first);
});

test("typing is refused on a closed thread", async () => {
  reset();
  const { id: conversationId } = await openThread();
  conversations[0].status = "CLOSED";
  const res = await thread.PATCH(req("customer", { action: "typing" }, "PATCH"), params(conversationId));
  assert.equal(res.status, 409, "a typing dot must not promise a reply that cannot be sent");
});

// ----------------------------------------------------------------------- inbox

test("the inbox lists live threads with unread counts and a safe preview", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("driverUser", conversationId, { body: "Outside now" });

  const res = await inbox.GET(req("customer"));
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.conversations.length, 1);

  const row = data.conversations[0];
  assert.equal(row.unread, 2, "the greeting and the message");
  assert.equal(row.preview.body, "Outside now");
  assert.equal(row.counterpart.displayName, "Sipho");
  assert.equal(row.booking.id, "order");

  await thread.PATCH(req("customer", { action: "read" }, "PATCH"), params(conversationId));
  const after = await (await inbox.GET(req("customer"))).json();
  assert.equal(after.conversations[0].unread, 0);
});

test("the inbox drops a thread the booking no longer puts you in", async () => {
  reset();
  await openThread();
  assert.equal((await (await inbox.GET(req("driverUser"))).json()).conversations.length, 1);

  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  assert.equal((await (await inbox.GET(req("driverUser"))).json()).conversations.length, 0);
});

test("pagination walks backwards without repeating or skipping", async () => {
  reset();
  const { id: conversationId } = await openThread();
  for (let i = 0; i < 5; i++) {
    await send("customer", conversationId, { body: `line ${i}` });
  }

  const page = await read("customer", conversationId, "?limit=3");
  assert.equal((page.data.messages as Row[]).length, 3);
  assert.equal(page.data.hasMore, true);

  const older = await read(
    "customer",
    conversationId,
    `?limit=3&before=${encodeURIComponent(String(page.data.nextBefore))}`,
  );
  const first = (page.data.messages as Row[]).map((m) => m.id);
  const second = (older.data.messages as Row[]).map((m) => m.id);
  assert.equal(first.some((x) => second.includes(x)), false, "no overlap");
  assert.equal(first.length + second.length, 6, "six messages: a greeting and five lines");
});

// -------------------------------------------------------------------- operator

test("an ordinary actor cannot reach the operator view of conversations", async () => {
  reset();
  await openThread();
  assert.equal((await adminList.GET(req("customer"))).status, 401);
  assert.equal((await adminRead.GET(req("driverUser"), params(conversations[0].id as string))).status, 401);
});

test("an operator sees which threads need attention without reading any of them", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("customer", conversationId, { body: "please hurry" });

  const res = await adminList.GET(req("operator"));
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.conversations.length, 1);
  assert.equal(data.conversations[0].messages, 2, "a count, not the messages");
  assert.equal(JSON.stringify(data).includes("please hurry"), false);
  assert.equal(data.summary.retentionDays, 90, "the operator is told how long this is kept");
  assert.match(data.summary.window, /100 most recently active/);
});

test("an operator reading a private thread leaves a mark", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("customer", conversationId, { body: "please hurry" });

  const res = await adminRead.GET(req("operator"), params(conversationId));
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal((data.conversation.messages as Row[]).length, 2);

  const audit = events.find((e) => e.event === "CHAT_READ_BY_OPERATOR")!;
  assert.ok(audit, "reading someone's messages is an act");
  assert.equal(audit.actorType, "OPERATOR");
  assert.equal((audit.metadata as Row).conversationId, conversationId);
  // There is no write verb at all on this surface.
  assert.equal("POST" in adminRead, false);
  assert.equal("PATCH" in adminRead, false);
});

test("a thread that does not exist is a 404 for an operator too", async () => {
  reset();
  assert.equal((await adminRead.GET(req("operator"), params("missing"))).status, 404);
});


test("pagination refuses a cursor from another conversation or before the viewer's history floor", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await send("customer", conversationId, { body: "Current thread" });
  const unrelated = { id: "foreign-private-cursor", conversationId: "other-private-thread", createdAt: new Date() };
  messages.push(unrelated);
  assert.equal((await read("customer", conversationId, "?before=foreign-private-cursor")).res.status, 404);
  const hidden = { id: "hidden-before-join", conversationId, createdAt: new Date(0) };
  messages.push(hidden);
  assert.equal((await read("driverUser", conversationId, "?before=hidden-before-join")).res.status, 404);
  assert.equal((await read("customer", conversationId, "?before=nonexistent-cursor")).res.status, 404);
});

test("opening from a stale booking snapshot never restores the departed driver", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const stale = structuredClone(booking);
  booking = newBooking({ driverId: "driver2", driver: { userId: "driverTwoUser", user: { name: "Ayanda Khumalo" } } });
  const { ensureConversation } = await import("../lib/chat");
  await ensureConversation(stale as never, "CUSTOMER_DRIVER");
  assert.equal(participants.find(p => p.userId === "driverUser")!.leftAt instanceof Date, true);
  assert.equal((await read("driverUser", conversationId)).res.status, 404);
  assert.equal((await read("driverTwoUser", conversationId)).res.status, 200);
});

test("a released driver is not projected as the customer's active counterpart before sync", async () => {
  reset();
  const { id: conversationId } = await openThread();
  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  assert.equal((await read("customer", conversationId)).data.counterpart, null);
  const response = await (await inbox.GET(req("customer"))).json();
  assert.equal(response.conversations[0].counterpart, null);
});


test("a delayed release hook cannot revoke a newly assigned General", async () => {
  reset();
  const { id: conversationId } = await openThread();
  await releasedDriverHook();
  booking = newBooking({ driverId: "driver2", driver: { userId: "driverTwoUser", user: { name: "Ayanda Khumalo" } } });
  await lifecycle.openDriverChat("order");
  await lifecycle.driverLeftChat("order");
  assert.equal(participants.find(p => p.userId === "driverTwoUser")!.leftAt, null);
  assert.equal((await read("driverTwoUser", conversationId)).res.status, 200);
  assert.equal((await send("driverTwoUser", conversationId, { body: "Current assignment message" })).res.status, 201);
});


test("a replacement General cannot quote hidden history into their own support case", async () => {
  reset();
  const { id: conversationId } = await openThread();
  const privateMessage = (await send("customer", conversationId, { body: "PRIVATE BEFORE REPLACEMENT" })).data.message;
  await releasedDriverHook();
  booking = newBooking({ driverId: "driver2", driver: { userId: "driverTwoUser", user: { name: "Ayanda Khumalo" } } });
  await lifecycle.openDriverChat("order");
  const response = await report.POST(req("driverTwoUser", { reason: "Please investigate this conversation", messageId: privateMessage.id }), params(conversationId));
  assert.equal(response.status, 201);
  assert.equal(JSON.stringify(cases).includes("PRIVATE BEFORE REPLACEMENT"), false);
});

test("customer sees honest chat availability after assignment or payment eligibility is lost", async () => {
  reset();
  const { id: conversationId } = await openThread();
  booking = newBooking({ driverId: null, driver: null, status: "PENDING" });
  const unassigned = (await read("customer", conversationId)).data;
  assert.equal(unassigned.conversation.canPost, false);
  assert.match(unassigned.conversation.reason, /General is assigned/);
  booking = newBooking({ paymentStatus: "REFUNDED" });
  assert.equal((await read("customer", conversationId)).data.conversation.canPost, false);
});


test("chat writes reject oversized bodies before parsing and refuse server-owned fields", async () => {
  reset();
  const { id: conversationId } = await openThread();
  assert.equal((await send("customer", conversationId, { body: "x".repeat(20_000) })).res.status, 413);
  assert.equal((await send("customer", conversationId, { body: "Hello", senderId: "driverUser" })).res.status, 400);
  const oversizedPatch = await thread.PATCH(req("customer", { action: "x".repeat(20_000) }, "PATCH"), params(conversationId));
  assert.equal(oversizedPatch.status, 413);
  const oversizedReport = await report.POST(req("customer", { reason: "x".repeat(20_000) }), params(conversationId));
  assert.equal(oversizedReport.status, 413);
  const invalidActor = await thread.PATCH(req("customer", { action: "read", actorType: "OPERATOR" }, "PATCH"), params(conversationId));
  assert.equal(invalidActor.status, 400);
});
