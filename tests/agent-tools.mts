import assert from "node:assert/strict";
import test from "node:test";

/**
 * Isolated: no database, no model. What this suite is for is the contract itself —
 * that a tool not on the allow-list does not exist, that arguments are refused
 * rather than interpreted generously, that permission is checked against a verified
 * session and never against anything the caller asserts, that a consequential tool
 * cannot run without a person saying yes, and that no tool can be persuaded to
 * return a handover code, a phone number or an address.
 *
 * The last one is a property of the whole registry rather than of any tool, so it
 * is asserted by walking every tool with seeded data that contains exactly those
 * things.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  NOAH_QUOTE_SECRET: "test-quote-secret-at-least-32-characters-long",
  NOWWW_REWARDS_ENABLED: "true",
  NOWWW_REWARDS_MAX_REDEEM_PERCENT: "50",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const { resetRateLimits } = await import("../lib/rate-limit");

/** Seeded with exactly the things that must never come back out. */
const SECRET_PHONE = "+27821234567";
const SECRET_EMAIL = "customer@test.invalid";
const SECRET_OTP = "482913";
const SECRET_PICKUP_CODE = "771204";
const SECRET_ADDRESS = "14 Lighthouse Road, Umhlanga Rocks";

const users: Record<string, Row> = {
  customer: { id: "customer", email: SECRET_EMAIL, name: "Thandi Mokoena", phone: SECRET_PHONE, role: "USER" },
  stranger: { id: "stranger", email: "nosy@test.invalid", name: "Nosy", phone: "+27829999999", role: "USER" },
  merchantUser: { id: "merchantUser", email: "shop@test.invalid", name: "Shop", phone: "+27828888888", role: "VENDOR" },
  driverUser: { id: "driverUser", email: "gen@test.invalid", name: "Sipho", phone: "+27827777777", role: "DRIVER" },
  operator: { id: "operator", email: "ops@test.invalid", name: "Ops", phone: "+27826666666", role: "ADMIN" },
};

let bookings: Row[];
let products: Row[];
let cases: Row[];
let events: Row[];
let rewardEntries: Row[];
let seq: number;

function reset() {
  resetRateLimits();
  seq = 0;
  cases = [];
  events = [];
  rewardEntries = [];
  products = [{
    id: "p1", vendorId: "store", name: "Full cream milk 2l", price: 34.99, category: "grocery",
    available: true, servedHot: false, priceConfirmed: true,
    vendor: {
      id: "store", businessName: "Umhlanga Fresh", approvalStatus: "APPROVED",
      services: ["GROCERY"], proposalOnly: false,
      user: { address: { address: SECRET_ADDRESS, lat: -29.72, lng: 31.08 } },
    },
  }];
  bookings = [{
    id: "order", userId: "customer", type: "GROCERY", status: "ASSIGNED",
    paymentStatus: "UNPAID", merchantStatus: "AWAITING_PAYMENT", fulfillment: "delivery",
    dispatchReady: false, driverId: "driver", total: 200, totalCents: 20_000,
    creditAppliedCents: 0, stripeSessionId: null, paymentProvider: null,
    // The things that must not leak, deliberately present on the row.
    otpCode: SECRET_OTP, pickupCode: SECRET_PICKUP_CODE,
    pickup: { address: SECRET_ADDRESS, lat: -29.72, lng: 31.08 },
    dropoff: { address: SECRET_ADDRESS, lat: -29.73, lng: 31.09 },
    createdAt: new Date(),
    vendor: { businessName: "Umhlanga Fresh", proposalOnly: false, userId: "merchantUser" },
    driver: { userId: "driverUser", user: { name: "Sipho Ndlovu" } },
    user: { name: "Thandi Mokoena" },
  }];
}
reset();

const id = (prefix: string) => `${prefix}${(seq += 1)}`;

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === "OR") return (value as Row[]).some((clause) => matches(row, clause));
    if (value === null) return row[key] === null || row[key] === undefined;
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      if ("not" in op) return op.not === null ? row[key] !== null : row[key] !== op.not;
      if ("gt" in op) return (row[key] as number) > (op.gt as number);
      return true;
    }
    return row[key] === value;
  });
}

Object.assign(globalThis, {
  prisma: {
    user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null },
    product: {
      findMany: async ({ where }: { where?: Row }) => {
        const ids = (where?.id as { in?: string[] } | undefined)?.in;
        return products.filter((p) => !ids || ids.includes(String(p.id)));
      },
    },
    vendor: {
      findUnique: async ({ where }: { where: Row }) =>
        where.id === "store" ? (products[0].vendor as Row) : null,
    },
    booking: {
      findUnique: async ({ where }: { where: Row }) => {
        const row = bookings.find((b) => b.id === where.id);
        return row ? structuredClone(row) : null;
      },
      findMany: async ({ where, take }: { where: Row; take?: number }) => {
        const rows = bookings.filter((b) => matches(b, where)).map((b) => structuredClone(b));
        return take ? rows.slice(0, take) : rows;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = bookings.filter((b) => matches(b, where));
        hit.forEach((b) => Object.assign(b, data));
        return { count: hit.length };
      },
      count: async ({ where }: { where: Row }) => bookings.filter((b) => matches(b, where)).length,
    },
    rewardEntry: {
      create: async ({ data }: { data: Row }) => {
        if (rewardEntries.some((e) => e.reference === data.reference)) {
          throw Object.assign(new Error("Unique"), { code: "P2002" });
        }
        const row: Row = { id: id("re"), status: "POSTED", lotId: null, expiresAt: null, createdAt: new Date(), ...data };
        rewardEntries.push(row);
        return row;
      },
      createMany: async ({ data }: { data: Row[] }) => {
        for (const row of data) rewardEntries.push({ id: id("re"), createdAt: new Date(), ...row });
        return { count: data.length };
      },
      findMany: async ({ where }: { where: Row }) => rewardEntries.filter((e) => matches(e, where)),
      findUnique: async ({ where }: { where: Row }) => rewardEntries.find((e) => e.id === where.id) ?? null,
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = rewardEntries.filter((e) => matches(e, where));
        hit.forEach((e) => Object.assign(e, data));
        return { count: hit.length };
      },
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
    notification: { create: async () => ({ id: "n" }), createMany: async () => ({ count: 0 }) },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn((globalThis as unknown as { prisma: Row }).prisma),
  },
});

const route = await import("../app/api/agent/tools/route");
const { AGENT_TOOLS, FORBIDDEN_OUTPUT_KEYS } = await import("../lib/agent/tools");
const contract = await import("../lib/agent/contract");
const { verifyQuote } = await import("../lib/agent-commerce");

const req = (actor: string | undefined, body?: Row, method = body ? "POST" : "GET") =>
  new Request("https://nowww.invalid/api/agent/tools", {
    method,
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

async function call(actor: string | undefined, tool: string, args: Row = {}, confirmed = false) {
  const res = await route.POST(req(actor, { tool, args, confirmed }, "POST"));
  return { res, body: await res.json() };
}

// --------------------------------------------------------------- the allow-list

test("a tool that is not declared does not exist", async () => {
  reset();
  const cases_ = ["delete_all_orders", "search_catalogue ", "", "__proto__", "constructor", "toString"];
  for (const name of cases_) {
    const { res, body } = await call("customer", name, {});
    assert.equal(res.status, 404, `${name} should not resolve`);
    assert.match(body.error, /Unknown tool/);
  }
});

test("a non-string tool name is refused rather than coerced", async () => {
  reset();
  for (const name of [null, 42, { name: "search_catalogue" }, ["search_catalogue"]]) {
    const res = await route.POST(req("customer", { tool: name, args: {} }, "POST"));
    assert.equal(res.status, 404);
  }
});

test("every declared tool states what it discloses, and a consequential one names its audit event", () => {
  for (const tool of Object.values(AGENT_TOOLS)) {
    assert.ok(tool.description.length > 20, `${tool.name} needs a real description`);
    assert.ok(tool.discloses.length > 0, `${tool.name} must say what it discloses`);
    assert.ok(tool.allowedRoles.length > 0, `${tool.name} must say who may call it`);
    if (!tool.readOnly) {
      assert.ok(tool.auditEvent, `${tool.name} changes state, so it must name its audit event`);
    }
  }
});

test("no tool exists that could create an order, take a payment or dispatch anyone", () => {
  // A guard on the registry rather than on one behaviour: adding such a tool
  // should fail here and make someone justify it.
  const names = Object.keys(AGENT_TOOLS).join(" ");
  for (const forbidden of ["create_order", "confirm_order", "pay", "checkout", "dispatch", "assign", "approve", "cancel", "send_message", "refund"]) {
    assert.equal(names.includes(forbidden), false, `the registry must not contain ${forbidden}`);
  }
});

// ---------------------------------------------------------------- permissions

test("permission is checked before arguments, so an unauthorised caller learns nothing about the surface", async () => {
  reset();
  // Deliberately invalid arguments. An anonymous caller must still get 401 and not
  // an argument hint that maps the tool.
  const { res, body } = await call(undefined, "list_my_orders", { limit: "not a number" });
  assert.equal(res.status, 401);
  assert.equal(/limit/.test(body.error), false, "no argument feedback for a caller who may not call it");
});

test("an anonymous caller can search the catalogue and nothing else", async () => {
  reset();
  const search = await call(undefined, "search_catalogue", { query: "milk" });
  assert.equal(search.res.status, 200);
  assert.equal(search.body.data.products.length, 1);

  for (const tool of ["list_my_orders", "order_status", "my_reward_credit", "prepare_basket_quote"]) {
    const { res } = await call(undefined, tool, { bookingId: "order", query: "milk", items: [] });
    assert.equal(res.status, 401, `${tool} must require a session`);
  }
});

test("a General cannot reach a customer's orders through the agent", async () => {
  reset();
  const { res } = await call("driverUser", "list_my_orders", {});
  assert.equal(res.status, 403, "the role is wrong, and it is told so rather than being given an empty list");
});

test("the manifest shows only what this caller may actually do", async () => {
  reset();
  const anonymous = await (await route.GET(req(undefined))).json();
  assert.deepEqual(anonymous.tools.map((t: Row) => t.name), ["search_catalogue"]);
  assert.equal(anonymous.role, "ANONYMOUS");

  const customer = await (await route.GET(req("customer"))).json();
  const names = customer.tools.map((t: Row) => t.name);
  assert.ok(names.includes("list_my_orders"));
  assert.ok(names.includes("apply_reward_credit"));
  // A client can show a confirmation step instead of discovering the refusal.
  const consequential = customer.tools.filter((t: Row) => t.needsConfirmation).map((t: Row) => t.name);
  assert.deepEqual(consequential.sort(), ["apply_reward_credit", "open_support_case"]);
});

// ------------------------------------------------------------------ arguments

test("arguments are validated, not interpreted generously", async () => {
  reset();
  const bad: Array<[string, Row, RegExp]> = [
    ["search_catalogue", {}, /query is required/],
    ["search_catalogue", { query: "milk", limit: 99 }, /between 1 and 20/],
    ["search_catalogue", { query: "milk", limit: "8" }, /whole number/],
    ["search_catalogue", { query: "milk", extra: true }, /Unexpected argument/],
    ["order_status", {}, /bookingId is required/],
    ["open_support_case", { category: "NONSENSE", subject: "hi", body: "something happened here" }, /category must be one of/],
    ["open_support_case", { category: "OTHER", subject: "hi", body: "short" }, /describe what happened/],
    ["apply_reward_credit", { bookingId: "order" }, /creditCents is required/],
    ["apply_reward_credit", { bookingId: "order", creditCents: -5 }, /between 1 and/],
  ];
  for (const [tool, args, pattern] of bad) {
    const { res, body } = await call("customer", tool, args, true);
    assert.equal(res.status, 400, `${tool} ${JSON.stringify(args)} should be refused`);
    assert.match(body.error, pattern);
  }
});

test("a tool cannot be handed a price, only asked to compute one", async () => {
  reset();
  // The registry has no tool that accepts money in, and the quote tool rejects
  // anything it did not declare.
  const { res, body } = await call("customer", "prepare_basket_quote", {
    items: [{ productId: "p1", quantity: 1 }], totalCents: 1,
  });
  assert.equal(res.status, 400);
  assert.match(body.error, /Unexpected argument/);
});

// --------------------------------------------------------------- confirmation

test("a consequential tool refuses without the caller's explicit yes", async () => {
  reset();
  const { res, body } = await call("customer", "open_support_case", {
    category: "DELIVERY_ISSUE", subject: "Late", body: "It has been two hours with no update.",
  });
  assert.equal(res.status, 428);
  assert.match(body.error, /explicit confirmation/);
  assert.equal(cases.length, 0, "and nothing happened");
});

test("confirmation cannot be smuggled in through the arguments", async () => {
  reset();
  const res = await route.POST(req("customer", {
    tool: "open_support_case",
    // The flag lives beside the tool call, not inside the model's own arguments.
    args: { category: "OTHER", subject: "Late", body: "It has been two hours.", confirmed: true },
  }, "POST"));
  // 428, not 400: confirmation is gated *before* arguments are parsed, so a flag
  // smuggled into the model's own arguments never reaches the parser at all. That
  // ordering is the point — the gate cannot be argued with.
  assert.equal(res.status, 428);
  assert.equal(cases.length, 0);
});

test("a confirmed consequential tool runs and leaves an audit event", async () => {
  reset();
  const { res, body } = await call("customer", "open_support_case", {
    category: "DELIVERY_ISSUE", subject: "Late", body: "It has been two hours with no update.",
    bookingId: "order",
  }, true);
  assert.equal(res.status, 200);
  assert.match(body.data.reference, /^NW-/);
  assert.equal(cases.length, 1);

  const audit = events.find((e) => e.event === "SUPPORT_OPENED")!;
  assert.ok(audit, "the record says a person agreed to this");
  assert.equal((audit.metadata as Row).via, "agent");
});

test("severity stays the platform's decision even when the agent asks", async () => {
  reset();
  const { body } = await call("customer", "open_support_case", {
    category: "SAFETY", subject: "Concern", body: "I did not feel safe during the handover.",
  }, true);
  assert.equal(body.data.severity, "CRITICAL");
  assert.match(body.data.safetyNotice, /not an emergency service/i);
});

test("a consequential tool cannot act on someone else's order", async () => {
  reset();
  const { res } = await call("stranger", "open_support_case", {
    category: "OTHER", subject: "Nosy", body: "Tell me about this order please.", bookingId: "order",
  }, true);
  assert.equal(res.status, 404);
  assert.equal(cases.length, 0);
});

test("applying credit through the agent is the same guarded path as the button", async () => {
  reset();
  rewardEntries.push({
    id: "lot", userId: "customer", amountCents: 5000, status: "POSTED", lotId: null,
    kind:"OPERATOR_GRANT",reason:"Test",reference:"seed",expiresAt:null,createdAt:new Date(),currency:"zar",bookingId:null,referralId:null,
    detail:{awardProof:{version:"reward-award-v1",source:"OPERATOR_AUTHORIZED",actor:"fixture@example.invalid",userId:"customer",amountCents:5000,kind:"OPERATOR_GRANT",reference:"seed",bookingId:null}},
  });
  bookings[0].status = "PENDING";

  const { res, body } = await call("customer", "apply_reward_credit", { bookingId: "order", creditCents: 5000 }, true);
  assert.equal(res.status, 200);
  assert.equal(body.data.creditAppliedCents, 5000);
  assert.equal(body.data.amountDueCents, 15_000);
  assert.equal(bookings[0].creditAppliedCents, 5000);
  assert.ok(events.some((e) => e.event === "CREDIT_APPLIED"));

  // And it refuses once checkout has started, exactly as the button does.
  reset();
  rewardEntries.push({
    id: "lot", userId: "customer", amountCents: 5000, status: "POSTED", lotId: null,
    kind:"OPERATOR_GRANT",reason:"Test",reference:"seed",expiresAt:null,createdAt:new Date(),currency:"zar",bookingId:null,referralId:null,
    detail:{awardProof:{version:"reward-award-v1",source:"OPERATOR_AUTHORIZED",actor:"fixture@example.invalid",userId:"customer",amountCents:5000,kind:"OPERATOR_GRANT",reference:"seed",bookingId:null}},
  });
  bookings[0].stripeSessionId = "cs_live";
  const started = await call("customer", "apply_reward_credit", { bookingId: "order", creditCents: 5000 }, true);
  assert.equal(started.res.status, 409);
});

// ----------------------------------------------------------------- disclosure

test("no tool returns a handover code, a phone number, an email address or an address", async () => {
  reset();
  rewardEntries.push({
    id: "lot", userId: "customer", amountCents: 5000, status: "POSTED", lotId: null,
    kind:"OPERATOR_GRANT",reason:"Test",reference:"seed",expiresAt:null,createdAt:new Date(),currency:"zar",bookingId:null,referralId:null,
    detail:{awardProof:{version:"reward-award-v1",source:"OPERATOR_AUTHORIZED",actor:"fixture@example.invalid",userId:"customer",amountCents:5000,kind:"OPERATOR_GRANT",reference:"seed",bookingId:null}},
  });

  // Every tool, with arguments that would reach the seeded row holding exactly the
  // values that must not escape. A leak under an innocent key name is still a
  // leak, so this checks values as well as keys.
  const invocations: Array<[string, Row, boolean]> = [
    ["search_catalogue", { query: "milk" }, false],
    ["list_my_orders", {}, false],
    ["order_status", { bookingId: "order" }, false],
    ["my_reward_credit", { bookingId: "order" }, false],
    ["prepare_basket_quote", { items: [{ productId: "p1", quantity: 1 }] }, false],
    ["open_support_case", { category: "OTHER", subject: "Hello", body: "Something to report here." }, true],
  ];

  for (const [tool, args, confirmed] of invocations) {
    const { res, body } = await call("customer", tool, args, confirmed);
    assert.equal(res.status, 200, `${tool} should have run: ${JSON.stringify(body)}`);
    const serialised = JSON.stringify(body.data);

    for (const forbidden of FORBIDDEN_OUTPUT_KEYS) {
      assert.equal(
        serialised.includes(`"${forbidden}"`),
        false,
        `${tool} returned a ${forbidden} field`,
      );
    }
    for (const [label, secret] of [
      ["handover code", SECRET_OTP],
      ["pickup code", SECRET_PICKUP_CODE],
      ["phone number", SECRET_PHONE],
      ["email address", SECRET_EMAIL],
      ["street address", SECRET_ADDRESS],
    ] as const) {
      assert.equal(serialised.includes(secret), false, `${tool} leaked a ${label}`);
    }
  }
});

test("a tool that could confirm an order exists refuses instead", async () => {
  reset();
  for (const tool of ["order_status", "my_reward_credit"]) {
    const { res, body } = await call("stranger", tool, { bookingId: "order" });
    assert.equal(res.status, 404, `${tool} must not confirm the order exists`);
    assert.match(body.error, /not found/i);
  }
});

// ------------------------------------------------------------------- honesty

test("the catalogue tool states what it cannot know", async () => {
  reset();
  const { body } = await call("customer", "search_catalogue", { query: "milk" });
  const limits = (body.data.limits as string[]).join(" ").toLowerCase();
  assert.match(limits, /allergen|dietary|halaal/);
  assert.match(limits, /not a live stock count/);
  // Per-product honesty as well as a blanket note.
  assert.equal(body.data.products[0].priceConfirmed, true);
  assert.equal(body.data.products[0].proposalOnly, false);
});

test("a quote from the agent is a customer-bound signed quote, not an order", async () => {
  reset();
  const { body } = await call("customer", "prepare_basket_quote", {
    items: [{ productId: "p1", quantity: 2 }],
  });
  assert.equal(body.data.totalCents, 6998);
  assert.match(body.data.note, /not an order/i);

  // The token is the ordinary signed quote, bound to this account and expiring.
  const verified = verifyQuote(body.data.token, "customer");
  assert.equal(verified.totalCents, 6998);
  assert.throws(() => verifyQuote(body.data.token, "stranger"), /another account/);
  assert.equal(bookings.length, 1, "and nothing was created");
});

test("the manifest states the rules the tools are actually built to", async () => {
  reset();
  const data = await (await route.GET(req("customer"))).json();
  const rules = (data.rules as string[]).join(" ").toLowerCase();
  assert.match(rules, /does not exist/);
  assert.match(rules, /explicit confirmation/);
  assert.match(rules, /never accepts a price/);
});

test("someone in danger is answered before any tool runs", async () => {
  reset();
  const res = await route.POST(req("customer", {
    tool: "search_catalogue",
    args: { query: "help me I am being followed and I am scared" },
  }, "POST"));
  const body = await res.json();
  assert.equal(body.mode, "safety");
  assert.equal(body.ok, false);
  assert.ok(body.safety.reply.length > 0);
  // And it is not answered with shopping.
  assert.equal("data" in body, false);
});

test("the contract's checks happen in an order that does not leak", async () => {
  // Unit-level, because the ordering is the design: existence, then permission,
  // then confirmation, then arguments.
  const registry = contract as unknown as Record<string, never>;
  void registry;
  const unknown = await contract.invokeTool(AGENT_TOOLS, "nope", { bad: 1 }, { identity: null, confirmed: true });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.status, 404);

  const unauthorised = await contract.invokeTool(AGENT_TOOLS, "list_my_orders", { bad: 1 }, { identity: null, confirmed: true });
  assert.equal(unauthorised.ok, false);
  if (!unauthorised.ok) assert.equal(unauthorised.status, 401);
});
