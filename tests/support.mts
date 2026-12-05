import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database. Proves that a case cannot be attached to someone
// else's booking, that internal operator notes never reach the person who
// raised it, that severity is assigned by the platform rather than chosen, and
// that a safety report never reads as though help is on the way.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

// Imported before reset() runs at module scope. Touches no database.
const { resetRateLimits } = await import("../lib/rate-limit");

const users: Record<string, Row> = {
  customer: { id: "customer", email: "customer@test.invalid", name: "Customer", phone: "+27821111111", role: "USER" },
  stranger: { id: "stranger", email: "stranger@test.invalid", name: "Stranger", phone: "+27821111112", role: "USER" },
  merchant: { id: "merchant", email: "merchant@test.invalid", name: "Merchant", phone: "+27821111113", role: "VENDOR" },
  driver: { id: "driver", email: "driver@test.invalid", name: "General", phone: "+27821111114", role: "DRIVER" },
  operator: { id: "operator", email: "ops@test.invalid", name: "Operator", phone: "+27821111115", role: "ADMIN" },
};

let cases: Row[];
let messages: Row[];
let notifications: Row[];
let events: Row[];
let booking: Row;

function reset() {
  // Opening a case is rate limited in production, and this suite deliberately
  // opens many. Each test starts from a clean allowance.
  resetRateLimits();
  cases = [];
  messages = [];
  notifications = [];
  events = [];
  booking = {
    id: "order", userId: "customer",
    vendor: { userId: "merchant" },
    driver: { userId: "driver" },
  };
}
reset();

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      return true;
    }
    return row[key] === value;
  });
}

Object.assign(globalThis, {
  prisma: {
    user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null },
    booking: { findUnique: async ({ where }: { where: Row }) => (where.id === "order" ? structuredClone(booking) : null) },
    supportCase: {
      create: async ({ data }: { data: Row }) => {
        const row: Row = {
          id: `case${cases.length + 1}`, status: "OPEN", assignedTo: null,
          createdAt: new Date(), resolution: null, ...data,
        };
        delete row.messages;
        cases.push(row);
        const nested = (data.messages as { create?: Row } | undefined)?.create;
        if (nested) messages.push({ id: `m${messages.length + 1}`, caseId: row.id, internal: false, createdAt: new Date(), ...nested });
        return row;
      },
      findUnique: async ({ where }: { where: Row }) => cases.find((c) => c.id === where.id) ?? null,
      findMany: async ({ where, select }: { where?: Row; select?: Row }) => {
        const rows = cases.filter((c) => !where || matches(c, where));
        const messageSelect = (select?.messages ?? {}) as { where?: Row };
        return rows.map((c) => ({
          ...c,
          raisedBy: users[String(c.raisedById)] ?? null,
          booking: c.bookingId ? { id: c.bookingId, type: "GROCERY", status: "PENDING", paymentStatus: "PAID" } : null,
          messages: messages
            .filter((m) => m.caseId === c.id)
            .filter((m) => (messageSelect.where?.internal === false ? m.internal === false : true)),
        }));
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = cases.find((c) => c.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      count: async ({ where }: { where: Row }) => cases.filter((c) => matches(c, where)).length,
    },
    supportMessage: {
      create: async ({ data }: { data: Row }) => {
        const row = { id: `m${messages.length + 1}`, internal: false, createdAt: new Date(), ...data };
        messages.push(row);
        return row;
      },
    },
    bookingEvent: { create: async ({ data }: { data: Row }) => { events.push(data); return data; } },
    notification: {
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
    pushDevice: { findMany: async () => [] },
    notificationDelivery: { createMany: async () => ({ count: 0 }) },
  },
});

const support = await import("../app/api/support/route");
const adminSupport = await import("../app/api/admin/support/route");
const { severityFor, newReference, SAFETY_NOTICE } = await import("../lib/support");

const req = (actor: string | undefined, body?: Row, method = body ? "POST" : "GET") =>
  new Request("https://nowww.invalid/api/support", {
    method,
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const validCase = {
  category: "DELIVERY_ISSUE",
  subject: "Order left at the wrong gate",
  body: "The General left it at number 12 instead of 21 and it is gone.",
};

test("anonymous callers cannot raise or read cases", async () => {
  reset();
  assert.equal((await support.GET(req(undefined))).status, 401);
  assert.equal((await support.POST(req(undefined, validCase))).status, 401);
  assert.equal(cases.length, 0);
});

test("a customer opens a case against their own order", async () => {
  reset();
  const res = await support.POST(req("customer", { ...validCase, bookingId: "order" }));
  assert.equal(res.status, 201);
  const payload = await res.json();
  assert.match(payload.case.reference, /^NW-[2-9BCDFGHJKLMNPQRSTVWXYZ]{6}$/);
  assert.equal(cases[0].raisedAs, "CUSTOMER");
  assert.equal(cases[0].bookingId, "order");
  assert.equal(events[0].event, "SUPPORT_OPENED");
});

test("a case cannot be attached to a stranger's order", async () => {
  reset();
  const res = await support.POST(req("stranger", { ...validCase, bookingId: "order" }));
  // 404, not 403: telling them it exists would confirm someone else's order.
  assert.equal(res.status, 404);
  assert.equal(cases.length, 0);
});

test("the merchant and the General on an order are recorded as themselves", async () => {
  reset();
  await support.POST(req("merchant", { ...validCase, bookingId: "order" }));
  assert.equal(cases[0].raisedAs, "MERCHANT");
  reset();
  await support.POST(req("driver", { ...validCase, bookingId: "order" }));
  assert.equal(cases[0].raisedAs, "DRIVER");
});

test("a safety report is always critical, whoever files it and however calmly", async () => {
  reset();
  const res = await support.POST(req("customer", {
    category: "SAFETY", subject: "Uncomfortable during the trip",
    body: "The General took a detour and would not explain why.",
  }));
  const payload = await res.json();
  assert.equal(payload.case.severity, "CRITICAL");
  assert.equal(payload.safetyNotice, SAFETY_NOTICE);
});

test("the safety notice never implies help is being sent", () => {
  assert.match(SAFETY_NOTICE, /not an emergency service/i);
  assert.match(SAFETY_NOTICE, /10111|10177/);
  // Nothing in it may suggest a response is on its way.
  assert.equal(/on (its|the) way|dispatch(ed|ing)?|we are coming/i.test(SAFETY_NOTICE), false);
});

test("severity is assigned by the platform, not chosen by the reporter", async () => {
  assert.equal(severityFor("SAFETY"), "CRITICAL");
  assert.equal(severityFor("PAYMENT_ISSUE"), "HIGH");
  assert.equal(severityFor("APP_PROBLEM"), "LOW");
  assert.equal(severityFor("LOST_ITEM"), "NORMAL");

  reset();
  // A caller asking for CRITICAL on a minor category must not get it.
  await support.POST(req("customer", { ...validCase, category: "APP_PROBLEM", severity: "CRITICAL" }));
  assert.equal(cases[0].severity, "LOW");
});

test("a thin report is refused rather than filed as unactionable", async () => {
  reset();
  for (const bad of [
    { ...validCase, category: "NONSENSE" },
    { ...validCase, subject: "x" },
    { ...validCase, body: "help" },
  ]) {
    assert.equal((await support.POST(req("customer", bad))).status, 400);
  }
  assert.equal(cases.length, 0);
});

test("an internal note never reaches the person who raised the case", async () => {
  reset();
  await support.POST(req("customer", validCase));
  const caseId = String(cases[0].id);

  await adminSupport.POST(req("operator", { caseId, action: "note", body: "Driver has two prior complaints." }));
  await adminSupport.POST(req("operator", { caseId, action: "reply", body: "We are looking into this." }));

  const mine = await (await support.GET(req("customer"))).json();
  const bodies = mine.cases[0].messages.map((m: Row) => m.body);
  assert.equal(bodies.includes("We are looking into this."), true);
  assert.equal(bodies.some((b: string) => b.includes("prior complaints")), false);

  // The operator sees both.
  const queue = await (await adminSupport.GET(req("operator"))).json();
  assert.equal(queue.cases[0].messages.length, 3);
});

test("only an operator can work the queue", async () => {
  reset();
  await support.POST(req("customer", validCase));
  assert.equal((await adminSupport.GET(req("customer"))).status, 401);
  assert.equal((await adminSupport.POST(req("customer", { caseId: String(cases[0].id), action: "note", body: "x" }))).status, 401);
  assert.equal(messages.filter((m) => m.internal).length, 0);
});

test("a customer only ever sees their own cases", async () => {
  reset();
  await support.POST(req("customer", validCase));
  await support.POST(req("stranger", validCase));
  const mine = await (await support.GET(req("customer"))).json();
  assert.equal(mine.cases.length, 1);
  assert.equal(mine.cases[0].raisedById ?? "customer", "customer");
});

test("replying to someone else's case is not a way to read it", async () => {
  reset();
  await support.POST(req("customer", validCase));
  const caseId = String(cases[0].id);
  const res = await support.PATCH(req("stranger", { caseId, body: "Let me see this" }, "PATCH"));
  assert.equal(res.status, 404);
  assert.equal(messages.length, 1);
});

test("resolving requires a reason the reporter can read", async () => {
  reset();
  await support.POST(req("customer", validCase));
  const caseId = String(cases[0].id);

  const bare = await adminSupport.POST(req("operator", { caseId, action: "status", status: "RESOLVED" }));
  assert.equal(bare.status, 400);
  assert.equal(cases[0].status, "OPEN");

  const done = await adminSupport.POST(req("operator", {
    caseId, action: "status", status: "RESOLVED", body: "Refunded in full and the merchant was retrained.",
  }));
  assert.equal(done.status, 200);
  assert.equal(cases[0].status, "RESOLVED");
  assert.equal(notifications.some((n) => n.type === "SUPPORT_RESOLVED"), true);
});

test("a reply from the reporter pulls the case back to the operator", async () => {
  reset();
  await support.POST(req("customer", validCase));
  const caseId = String(cases[0].id);
  await adminSupport.POST(req("operator", { caseId, action: "status", status: "WAITING_ON_CUSTOMER" }));
  assert.equal(cases[0].status, "WAITING_ON_CUSTOMER");

  await support.PATCH(req("customer", { caseId, body: "Here is the photo you asked for." }, "PATCH"));
  assert.equal(cases[0].status, "IN_PROGRESS");
});

test("a closed case cannot be reopened by replying to it", async () => {
  reset();
  await support.POST(req("customer", validCase));
  const caseId = String(cases[0].id);
  await adminSupport.POST(req("operator", { caseId, action: "status", status: "CLOSED", body: "Duplicate of NW-AAAAAA." }));
  const res = await support.PATCH(req("customer", { caseId, body: "But wait" }, "PATCH"));
  assert.equal(res.status, 409);
});

test("references are readable aloud and do not repeat", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const ref = newReference();
    assert.match(ref, /^NW-[2-9BCDFGHJKLMNPQRSTVWXYZ]{6}$/);
    // No vowels, no 0/O, no 1/I: nothing to mishear or spell by accident.
    assert.equal(/[AEIOU01]/.test(ref.slice(3)), false);
    seen.add(ref);
  }
  assert.ok(seen.size > 495, "references should not collide in a small sample");
});

test("the emergency numbers reach the screen without a request succeeding", async () => {
  // They arrived only in the /api/support response, so the web page showed no
  // numbers when it could not load (offline) or would not (signed out), and the
  // app showed none offline. Those are the moments they matter.
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  const page = read("../app/support/page.tsx");
  assert.doesNotMatch(page, /safetyNotice/, "the web page reads the notice from the server again");
  assert.match(page, /category === "SAFETY" \? \(/, "the safety notice is conditional on something besides the category");
  const signedOut = page.slice(page.indexOf("if (signedOut)"), page.indexOf("return (", page.indexOf("if (signedOut)") + 30));
  assert.match(signedOut, /EMERGENCY_LINE/, "the signed-out view no longer gives the emergency numbers");

  const app = read("../mobile/app/support.tsx");
  assert.match(app, /\{notice \?\? SAFETY_NOTICE\}/, "the app shows nothing until the server answers again");
});

test("the app's bundled notice is the server's, word for word", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../mobile/src/safety.ts", import.meta.url), "utf8");
  assert.ok(app.includes(JSON.stringify(SAFETY_NOTICE)), "mobile/src/safety.ts has drifted from lib/safety-notice.ts");
});

test("the numbers in the notice can be dialled from a phone", async () => {
  const React = (await import("react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { EmergencyText } = await import("../components/support/emergency-notice.js");
  const { EMERGENCY_NUMBERS } = await import("../lib/safety-notice");
  const html = renderToStaticMarkup(React.createElement(EmergencyText, { text: SAFETY_NOTICE }));
  for (const { number } of EMERGENCY_NUMBERS) assert.match(html, new RegExp(`<a href="tel:${number}"[^>]*>${number}</a>`));
  // Linking changes nothing a person reads.
  assert.equal(html.replace(/<[^>]+>/g, ""), SAFETY_NOTICE);
  // And the numbers are South Africa's.
  assert.deepEqual(EMERGENCY_NUMBERS.map((e) => e.number), ["10111", "10177"]);
});
