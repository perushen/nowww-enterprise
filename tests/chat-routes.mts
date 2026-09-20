import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

// Isolated: no database. The policy suite proves the rules; this one proves the
// handlers actually ask them — on every call, for a conversation id that
// arrived in a request from someone who may no longer be entitled to it.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const users: Record<string, Row> = {
  customer: { id: "customer", email: "c@test.invalid", name: "Customer", phone: "+27821111101", role: "USER" },
  driverUser: { id: "driverUser", email: "d@test.invalid", name: "Thabo", phone: "+27821111102", role: "DRIVER" },
  otherDriverUser: { id: "otherDriverUser", email: "d2@test.invalid", name: "Sipho", phone: "+27821111103", role: "DRIVER" },
  merchantUser: { id: "merchantUser", email: "m@test.invalid", name: "Corner Store", phone: "+27821111104", role: "VENDOR" },
  stranger: { id: "stranger", email: "s@test.invalid", name: "Stranger", phone: "+27821111105", role: "USER" },
  operator: { id: "operator", email: "o@test.invalid", name: "Operator", phone: "+27821111106", role: "ADMIN" },
};

let booking: Row;
let conversations: Row[];
let messages: Row[];
let notifications: Row[];
let cases: Row[];
let caseMessages: Row[];
let reports: Row[];

function reset() {
  booking = {
    id: "booking", userId: "customer", status: "ASSIGNED", paymentStatus: "PAID",
    vendorId: "store", merchantStatus: "PREPARING", lifecycleUpdatedAt: new Date(),
    driver: { userId: "driverUser" },
    vendor: { userId: "merchantUser", approvalStatus: "APPROVED", proposalOnly: false },
  };
  conversations = [];
  messages = [];
  notifications = [];
  cases = [];
  caseMessages = [];
  reports = [];
}
reset();

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "bookingId_channel_counterpartId") {
      const compound = value as Row;
      return row.bookingId === compound.bookingId && row.channel === compound.channel &&
        row.counterpartId === compound.counterpartId;
    }
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("not" in op) return row[key] !== op.not;
      if ("lt" in op) return (row[key] as Date) < (op.lt as Date);
      return true;
    }
    return row[key] === value;
  });
}

let sequence = 0;
const db = {
  user: {
    findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null,
    findMany: async ({ where }: { where: Row }) =>
      Object.values(users).filter((user) => matches(user, where)),
  },
  booking: {
    findUnique: async ({ where }: { where: Row }) =>
      where.id === booking.id ? structuredClone(booking) : null,
  },
  conversation: {
    findUnique: async ({ where }: { where: Row }) =>
      structuredClone(conversations.find((row) => matches(row, where)) ?? null),
    findMany: async ({ where }: { where: Row }) =>
      conversations.filter((row) => matches(row, where)).map((row) => ({
        ...structuredClone(row),
        reports: reports.filter((report) => report.conversationId === row.id)
          .map((report) => ({ reportedById: report.reportedById })),
      })),
    findFirst: async ({ where }: { where: Row }) =>
      structuredClone(conversations.find((row) => matches(row, where)) ?? null),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = conversations.filter((row) => matches(row, where));
      hit.forEach((row) => Object.assign(row, data));
      return { count: hit.length };
    },
    upsert: async ({ where, create, update }: { where: Row; create: Row; update: Row }) => {
      const existing = conversations.find((row) => matches(row, where));
      if (existing) {
        Object.assign(existing, update);
        return structuredClone(existing);
      }
      const row = { id: `conv${++sequence}`, status: "OPEN", openedAt: new Date(), customerMutedAt: null, counterpartMutedAt: null, ...create };
      conversations.push(row);
      return structuredClone(row);
    },
  },
  chatMessage: {
    create: async ({ data }: { data: Row }) => {
      const row = { id: `msg${++sequence}`, deliveredAt: null, readAt: null, createdAt: new Date(), ...data };
      messages.push(row);
      return structuredClone(row);
    },
    findMany: async ({ where, orderBy, take }: { where: Row; orderBy?: Row[]; take?: number }) => {
      const hit = messages.filter((row) => matches(row, where));
      // Honour the ordering the caller asked for, so a handler that forgets to
      // ask is caught here rather than by someone reading a jumbled thread.
      if (orderBy?.length) {
        const descending = Object.values(orderBy[0])[0] === "desc";
        hit.sort((a, b) => {
          const byTime = Number(a.createdAt as Date) - Number(b.createdAt as Date);
          const order = byTime || String(a.id).localeCompare(String(b.id));
          return descending ? -order : order;
        });
      }
      return hit.slice(0, take ?? 50).map((row) => structuredClone(row));
    },
    count: async ({ where }: { where: Row }) => messages.filter((row) => matches(row, where)).length,
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = messages.filter((row) => matches(row, where));
      hit.forEach((row) => Object.assign(row, data));
      return { count: hit.length };
    },
  },
  supportCase: {
    create: async ({ data }: { data: Row }) => {
      const row = { id: `case${++sequence}`, status: "OPEN", ...data };
      const nested = (data.messages as { create?: Row } | undefined)?.create;
      if (nested) caseMessages.push({ caseId: row.id, ...nested });
      delete (row as Row).messages;
      cases.push(row);
      return structuredClone(row);
    },
  },
  chatReport: {
    create: async ({ data }: { data: Row }) => {
      const row = { id: `report${++sequence}`, createdAt: new Date(), ...data };
      reports.push(row);
      return structuredClone(row);
    },
    findFirst: async ({ where }: { where: Row }) => {
      const hit = reports.find((row) =>
        row.conversationId === where.conversationId && row.reportedById === where.reportedById);
      if (!hit) return null;
      const linked = cases.find((row) => row.id === hit.supportCaseId);
      const openStatuses = ["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER"];
      if (!linked || !openStatuses.includes(String(linked.status))) return null;
      return { case: { reference: linked.reference } };
    },
  },
  notification: {
    create: async ({ data }: { data: Row }) => {
      const row = { id: `note${++sequence}`, ...data };
      notifications.push(row);
      return row;
    },
  },
  pushDevice: { findMany: async () => [] },
  notificationDelivery: { createMany: async () => ({ count: 0 }) },
};

Object.assign(globalThis, {
  prisma: { ...db, $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db) },
});

const chat = await import("../app/api/chat/route");
const thread = await import("../app/api/chat/messages/route");
const report = await import("../app/api/chat/report/route");
const { resetRateLimits } = await import("../lib/rate-limit");

beforeEach(() => {
  reset();
  resetRateLimits();
});

const request = (actor: string, body?: Row, url = "https://nowww.invalid/api/chat", method = body ? "POST" : "GET") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json", "x-nowww-user-id": actor },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const send = (actor: string, body: Row) => chat.POST(request(actor, body));
const channels = async (actor: string) => {
  const response = await chat.GET(request(actor, undefined, "https://nowww.invalid/api/chat?bookingId=booking"));
  return { status: response.status, body: await response.json() };
};

test("the customer and the assigned General can hold a conversation", async () => {
  const first = await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "At the blue gate" });
  assert.equal(first.status, 200);
  const sent = await first.json();
  assert.equal(sent.message.body, "At the blue gate");
  assert.equal(sent.message.mine, true);

  const reply = await send("driverUser", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "Two minutes away" });
  assert.equal(reply.status, 200);
  // Both messages belong to the one conversation the relationship has.
  assert.equal(conversations.length, 1);

  const page = await thread.GET(request("customer", undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${sent.conversationId}`));
  const history = await page.json();
  assert.deepEqual(history.messages.map((m: Row) => m.body), ["At the blue gate", "Two minutes away"]);
  // Oldest first, and the reply is marked as someone else's.
  assert.equal(history.messages[1].mine, false);
  assert.equal(history.canSend, true);
});

test("a stranger cannot read, send or even learn that the booking exists", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hello" });
  const conversationId = String(conversations[0].id);

  const listed = await channels("stranger");
  assert.equal(listed.status, 404);

  const sent = await send("stranger", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hello" });
  assert.equal(sent.status, 404);

  const read = await thread.GET(request("stranger", undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversationId}`));
  assert.equal(read.status, 404);
  assert.equal(messages.length, 1);
});

test("holding a conversation id is not permission to keep reading it", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "at the gate" });
  const conversationId = String(conversations[0].id);

  const whileAssigned = await thread.GET(request("driverUser", undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversationId}`));
  assert.equal(whileAssigned.status, 200);

  // The General releases the job and another takes it. The id they still hold
  // stops working on the next call, without anyone revoking anything.
  booking.driver = { userId: "otherDriverUser" };

  const afterRelease = await thread.GET(request("driverUser", undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversationId}`));
  assert.equal(afterRelease.status, 404);

  // And the General who now has the job gets their own conversation, not the
  // one the customer was having with the last one.
  await send("otherDriverUser", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "On my way" });
  assert.equal(conversations.length, 2);
  const theirs = conversations.find((row) => row.counterpartId === "otherDriverUser")!;
  assert.equal(messages.filter((row) => row.conversationId === theirs.id).length, 1);
});

test("a General cannot message the store, and a store cannot message the General", async () => {
  assert.equal((await send("driverUser", { bookingId: "booking", channel: "CUSTOMER_MERCHANT", body: "hi" })).status, 404);
  assert.equal((await send("merchantUser", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hi" })).status, 404);
  assert.equal(messages.length, 0);
});

test("an unpaid booking has no conversation to open", async () => {
  booking.paymentStatus = "UNPAID";
  assert.equal((await channels("customer")).status, 404);
  assert.equal((await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hi" })).status, 404);
});

test("the channel list offers the conversation before anyone has used it", async () => {
  const listed = await channels("customer");
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.channels.map((c: Row) => c.channel), ["CUSTOMER_MERCHANT", "CUSTOMER_DRIVER"]);
  const general = listed.body.channels.find((c: Row) => c.channel === "CUSTOMER_DRIVER");
  assert.equal(general.conversationId, null);
  assert.equal(general.canSend, true);
  // Named, so the customer knows who they are about to message.
  assert.equal(general.counterpartName, "Thabo");
  assert.equal(general.counterpartLabel, "Your General");
  assert.equal(general.unread, 0);
});

// Everyone is somebody else's counterpart. A header written from one side is
// wrong on the other, which is the kind of thing a passing test suite will
// happily not notice.
test("each side is shown the person at the other end, not themselves", async () => {
  const forCustomer = (await channels("customer")).body.channels
    .find((c: Row) => c.channel === "CUSTOMER_DRIVER");
  assert.equal(forCustomer.counterpartName, "Thabo");
  assert.equal(forCustomer.counterpartLabel, "Your General");

  const forGeneral = (await channels("driverUser")).body.channels
    .find((c: Row) => c.channel === "CUSTOMER_DRIVER");
  assert.equal(forGeneral.counterpartName, "Customer");
  assert.equal(forGeneral.counterpartLabel, "The customer");

  const forStore = (await channels("merchantUser")).body.channels
    .find((c: Row) => c.channel === "CUSTOMER_MERCHANT");
  assert.equal(forStore.counterpartName, "Customer");
  assert.equal(forStore.counterpartLabel, "The customer");

  // A General is shown only their own conversation, whatever the customer has.
  assert.deepEqual(
    (await channels("driverUser")).body.channels.map((c: Row) => c.channel),
    ["CUSTOMER_DRIVER"],
  );

  // An operator is neither side and is reading to settle something, so they
  // are given both names rather than a point of view.
  const forOperator = (await channels("operator")).body.channels
    .find((c: Row) => c.channel === "CUSTOMER_DRIVER");
  assert.equal(forOperator.counterpartName, "Customer and Thabo");
  assert.equal(forOperator.counterpartLabel, "Customer and General");
});

test("a closed booking can still be read and no longer written to", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "thanks" });
  const conversationId = String(conversations[0].id);

  booking.status = "COMPLETED";
  booking.lifecycleUpdatedAt = new Date(Date.now() - 3 * 60 * 60_000);

  const page = await thread.GET(request("customer", undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversationId}`));
  assert.equal(page.status, 200);
  const history = await page.json();
  assert.equal(history.canSend, false);
  assert.match(history.reason, /support case/);

  const late = await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "one more thing" });
  assert.equal(late.status, 409);
  assert.equal(messages.length, 1);
});

test("an operator can read the conversation and cannot write into it", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "where are you" });
  const conversationId = String(conversations[0].id);

  const page = await thread.GET(request("operator", undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversationId}`));
  assert.equal(page.status, 200);
  assert.equal((await page.json()).canSend, false);

  const attempt = await send("operator", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "operator here" });
  assert.equal(attempt.status, 409);
});

test("a phone number typed into the box is removed and the sender is told", async () => {
  const response = await send("customer", {
    bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "call me on 082 111 1101 when you arrive",
  });
  const sent = await response.json();
  assert.equal(sent.message.redacted, true);
  assert.ok(!sent.message.body.includes("082 111 1101"));
  assert.match(sent.notice, /Contact details were removed/);
  // And it is stored redacted, not redacted on the way out.
  assert.ok(!String(messages[0].body).includes("082 111 1101"));
});

test("an empty or oversized message is refused", async () => {
  for (const body of ["", "   ", "x".repeat(1001), 42, null]) {
    const response = await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body });
    assert.equal(response.status, 400, `accepted: ${JSON.stringify(body)}`);
  }
  assert.equal(messages.length, 0);
});

test("a quick exchange notifies once, not once per message", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "one" });
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "two" });
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "three" });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].userId, "driverUser");

  // Nothing about the message reaches a notification, because a wake-up push
  // can put it on a lock screen.
  assert.equal(notifications[0].title, "New message");
  assert.ok(!JSON.stringify(notifications[0]).includes("one"));

  // Once the General has read them, the next message tells them again.
  await thread.PATCH(request("driverUser", { conversationId: conversations[0].id },
    "https://nowww.invalid/api/chat/messages", "PATCH"));
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "four" });
  assert.equal(notifications.length, 2);
});

test("marking read only ever clears the other side's messages", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "mine" });
  await send("driverUser", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "theirs" });

  const response = await thread.PATCH(request("customer", { conversationId: conversations[0].id },
    "https://nowww.invalid/api/chat/messages", "PATCH"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).read, 1);

  const mine = messages.find((row) => row.authorId === "customer")!;
  const theirs = messages.find((row) => row.authorId === "driverUser")!;
  assert.equal(mine.readAt, null);
  assert.notEqual(theirs.readAt, null);
});

test("sending is rate limited per account", async () => {
  let limited = 0;
  for (let i = 0; i < 35; i++) {
    const response = await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: `message ${i}` });
    if (response.status === 429) limited++;
  }
  assert.ok(limited >= 5, `expected the last few to be limited, got ${limited}`);
});

test("an unauthenticated caller gets nothing", async () => {
  const anonymous = new Request("https://nowww.invalid/api/chat?bookingId=booking");
  assert.equal((await chat.GET(anonymous)).status, 401);
});


// Chat opens a line between two strangers. Opening it without a way to report
// what comes down it would be the wrong half of the feature.
test("a reported conversation reaches an operator with the words in it", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "where are you" });
  await send("driverUser", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "something unpleasant" });

  const response = await report.POST(request("customer", {
    bookingId: "booking", channel: "CUSTOMER_DRIVER", reason: "HARASSMENT",
    detail: "He would not stop after I asked.",
  }, "https://nowww.invalid/api/chat/report"));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.reference, "a reference someone can read down a phone line");
  assert.match(body.notice, /not an emergency service/);

  // Harassment by someone who knows where you live is filed as a safety
  // matter, not queued behind billing questions.
  assert.equal(cases.length, 1);
  assert.equal(cases[0].category, "SAFETY");
  assert.equal(cases[0].severity, "CRITICAL");
  assert.equal(cases[0].bookingId, "booking");

  // The case carries the words as they stood, because the conversation itself
  // is deleted at the end of its retention period.
  const filed = String(caseMessages[0].body);
  assert.match(filed, /something unpleasant/);
  assert.match(filed, /would not stop after I asked/);
  // Roles, not account ids: an operator needs to know who said it.
  assert.match(filed, /DRIVER \(/);
  assert.ok(!filed.includes("driverUser"));
});

test("reporting stops the conversation buzzing the person who reported it", async () => {
  await send("driverUser", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "first" });
  assert.equal(notifications.length, 1);

  await report.POST(request("customer", {
    bookingId: "booking", channel: "CUSTOMER_DRIVER", reason: "SPAM",
  }, "https://nowww.invalid/api/chat/report"));

  // Read them, so the next message would otherwise notify again.
  await thread.PATCH(request("customer", { conversationId: conversations[0].id },
    "https://nowww.invalid/api/chat/messages", "PATCH"));
  const before = notifications.length;
  await send("driverUser", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "second" });

  assert.equal(notifications.length, before, "a muted reader is not buzzed");
  // The message still arrives. Muting is not blocking: they may be holding the order.
  const page = await thread.GET(request("customer", undefined,
    `https://nowww.invalid/api/chat/messages?conversationId=${conversations[0].id}`));
  assert.deepEqual((await page.json()).messages.map((m: Row) => m.body), ["first", "second"]);
});

test("reporting twice adds noise, so the second report returns the first case", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hello" });
  const first = await (await report.POST(request("customer", {
    bookingId: "booking", channel: "CUSTOMER_DRIVER", reason: "SPAM",
  }, "https://nowww.invalid/api/chat/report"))).json();

  const second = await report.POST(request("customer", {
    bookingId: "booking", channel: "CUSTOMER_DRIVER", reason: "SPAM",
  }, "https://nowww.invalid/api/chat/report"));
  const repeat = await second.json();

  assert.equal(second.status, 200);
  assert.equal(repeat.reference, first.reference);
  assert.equal(cases.length, 1, "one open case per person per conversation");
  assert.match(repeat.message, /already has this conversation/);
});

test("a stranger cannot report a conversation, and an operator cannot report one to themselves", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hello" });

  const stranger = await report.POST(request("stranger", {
    bookingId: "booking", channel: "CUSTOMER_DRIVER", reason: "SPAM",
  }, "https://nowww.invalid/api/chat/report"));
  assert.equal(stranger.status, 404);

  const operator = await report.POST(request("operator", {
    bookingId: "booking", channel: "CUSTOMER_DRIVER", reason: "SPAM",
  }, "https://nowww.invalid/api/chat/report"));
  assert.equal(operator.status, 403);
  assert.equal(cases.length, 0);
});

test("a report needs a reason the platform recognises", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hello" });
  for (const reason of ["", "URGENT!!", 7, undefined]) {
    const response = await report.POST(request("customer", {
      bookingId: "booking", channel: "CUSTOMER_DRIVER", reason,
    }, "https://nowww.invalid/api/chat/report"));
    assert.equal(response.status, 400);
  }
  assert.equal(cases.length, 0);
});

test("either side can mute and unmute without losing the thread", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hello" });

  const muted = await chat.PATCH(request("driverUser",
    { bookingId: "booking", channel: "CUSTOMER_DRIVER", muted: true },
    "https://nowww.invalid/api/chat", "PATCH"));
  assert.equal(muted.status, 200);
  assert.equal(conversations[0].counterpartMutedAt !== null, true);

  const listed = (await channels("driverUser")).body.channels[0];
  assert.equal(listed.muted, true);
  assert.equal(listed.canSend, true, "muting is not leaving");

  await chat.PATCH(request("driverUser",
    { bookingId: "booking", channel: "CUSTOMER_DRIVER", muted: false },
    "https://nowww.invalid/api/chat", "PATCH"));
  assert.equal(conversations[0].counterpartMutedAt, null);
  assert.equal((await channels("driverUser")).body.channels[0].muted, false);
});

test("a stranger cannot mute someone else's conversation", async () => {
  await send("customer", { bookingId: "booking", channel: "CUSTOMER_DRIVER", body: "hello" });
  const response = await chat.PATCH(request("stranger",
    { bookingId: "booking", channel: "CUSTOMER_DRIVER", muted: true },
    "https://nowww.invalid/api/chat", "PATCH"));
  assert.equal(response.status, 404);
  assert.equal(conversations[0].customerMutedAt, null);
  assert.equal(conversations[0].counterpartMutedAt, null);
});
