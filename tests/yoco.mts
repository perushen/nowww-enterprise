import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { createHmac } from "node:crypto";

type Row = Record<string, unknown>;
type Args = { where: Row; data: Row; include?: Row; select?: Row; create: Row; update: Row };
let booking: Row, attempt: Row | null, events: Row[], ledger: Row[], heartbeat: Row[];
let calls: { path: string; body: Row; key: string }[], timeout: boolean, patch: Row, beforeClaim: (() => void) | null;
let duplicateEvent: boolean;
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Row[]).some(w => matches(row, w));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const op = value as Row;
      if (op.in) return (op.in as unknown[]).includes(row[key]);
      if (op.notIn) return !(op.notIn as unknown[]).includes(row[key]);
      if ("not" in op) return row[key] !== op.not;
      if (op.startsWith) return String(row[key]).startsWith(String(op.startsWith));
    }
    return row[key] === value;
  });
}
const foundAttempt = ({ where, include }: Args) => attempt && matches(attempt, where) ? { ...structuredClone(attempt), ...(include?.booking ? { booking: structuredClone(booking) } : {}) } : null;
const foundBooking = ({ select }: Args) => ({ ...structuredClone(booking), ...(select?.yocoAttempt ? { yocoAttempt: attempt } : {}) });
const db: Row = {
  booking: {
    findUnique: async (args: Args) => foundBooking(args), findUniqueOrThrow: async (args: Args) => foundBooking(args),
    updateMany: async ({ where, data }: Args) => { const hook = beforeClaim; beforeClaim = null; hook?.(); if (!matches(booking, where)) return { count: 0 }; Object.assign(booking, data); return { count: 1 }; },
  },
  yocoAttempt: {
    findUnique: async (args: Args) => foundAttempt(args), findUniqueOrThrow: async (args: Args) => { const row = foundAttempt(args); assert.ok(row); return row; },
    create: async ({ data }: Args) => { if (attempt) throw Object.assign(Error(), { code: "P2002" }); attempt = { id: "attempt", createdAt: new Date(), status: "INITIALIZING", checkoutId: null, checkoutUrl: null, paymentId: null, refundId: null, refundStatus: null, refundRequestedAt: null, ...data }; return structuredClone(attempt); },
    update: async ({ data }: Args) => { Object.assign(attempt!, data); return structuredClone(attempt); },
    updateMany: async ({ where, data }: Args) => { if (!attempt || !matches(attempt, where)) return { count: 0 }; Object.assign(attempt, data); return { count: 1 }; },
  },
  paymentEvent: {
    upsert: async ({ where, create, update }: Args) => { if (duplicateEvent) { duplicateEvent = false; throw Object.assign(Error("Concurrent insert"), { code: "P2002" }); } let row = events.find(e => e.providerEventId === where.providerEventId); if (row) Object.assign(row, update); else { row = { status: "RECEIVED", ...create }; events.push(row); } return structuredClone(row); },
    findUnique: async ({ where }: Args) => structuredClone(events.find(e => e.providerEventId === where.providerEventId) ?? null),
    update: async ({ where, data }: Args) => { const row = events.find(e => matches(e, where)); assert.ok(row); Object.assign(row, data); return row; },
    updateMany: async ({ where, data }: Args) => { const rows = events.filter(e => matches(e, where)); rows.forEach(e => Object.assign(e, data)); return { count: rows.length }; },
  },
  bookingEvent: { create: async () => ({}) },
  ledgerEntry: {
    findMany: async ({ where }: Args) => ledger.filter(e => where?.reference ? !String(e.reference).endsWith(":reversal") : true),
    createMany: async ({ data }: Args) => { let count = 0; for (const row of data as unknown as Row[]) if (!ledger.some(e => e.reference === row.reference)) { ledger.push(row); count++; } return { count }; },
  },
  user: { findUnique: async () => ({ id: "customer", email: "buyer@example.invalid", name: "Buyer", phone: "+27821111111", role: "USER" }) },
  vendor: { findUnique: async () => null }, notification: { create: async () => ({ id: "notice" }) },
  pushDevice: { findMany: async () => [] }, driver: { findMany: async () => [] },
  opsHeartbeat: { upsert: async ({ create }: Args) => { heartbeat.push(create); return create; } },
  $queryRaw: async () => [],
};
db.$transaction = async (fn: (db: Row) => unknown) => fn(db);
Object.assign(globalThis, { prisma: db });
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input)); assert.equal(url.origin, "https://payments.yoco.com");
  const body = JSON.parse(String(init?.body)), key = new Headers(init?.headers).get("Idempotency-Key")!;
  assert.ok(key); assert.equal(init?.redirect, "error"); calls.push({ path: url.pathname, body, key });
  if (timeout) throw Error("sensitive provider failure must not escape");
  const response = url.pathname.endsWith("/refund") ? { id: "ch_test", refundId: "rfd_test", status: "succeeded", ...patch } :
    { id: "ch_test", redirectUrl: "https://c.yoco.com/checkout/test", amount: body.amount, currency: "ZAR", processingMode: String(attempt?.mode), status: "created", ...patch };
  return new Response(JSON.stringify(response), { status: 200 });
}) as typeof fetch;
const api = await import("../lib/yoco");
const payments = await import("../lib/yoco-payments");
const webhook = await import("../app/api/webhooks/yoco/route");
const confirm = await import("../app/api/checkout/yoco/confirm/route");
const forwarding = await import("../app/pay/yoco/[token]/route");
const checkoutRoute = await import("../app/api/checkout/route");
const { whatsappPaymentLink } = await import("../lib/messaging/whatsapp-payment");
const env = await import("../lib/env");
const { safeCheckoutUrl } = await import("../lib/checkout-url");
const { paidInTestMode } = await import("../lib/payouts");
const { returnParams, paymentCheckUrl, checkPayment } = await import("../lib/payment-return");
const secret = "whsec_" + Buffer.alloc(32, 7).toString("base64");
beforeEach(() => {
  Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", PAYMENT_PROVIDER: "yoco", YOCO_SECRET_KEY: "sk_test_isolated", YOCO_WEBHOOK_SECRET: secret, YOCO_LIVE_ENABLED: "false", NEXT_PUBLIC_APP_URL: "https://nowww.co.za" });
  delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; delete process.env.VERCEL_ENV;
  booking = { id: "booking", userId: "customer", type: "GROCERY", status: "PENDING", paymentStatus: "UNPAID", paymentProvider: null, stripeSessionId: null, stripePaymentIntentId: null, total: 170, totalCents: 17000, creditAppliedCents: 0, currency: "zar", vendor: null, vendorId: null, orderLines: [], aiAgentLog: {}, dispatchReady: false };
  attempt = null; calls = []; events = []; ledger = []; heartbeat = []; timeout = false; patch = {}; beforeClaim = null; duplicateEvent = false;
});
const event = (type = "payment.succeeded", overrides: Row = {}) => api.readYocoEvent({ id: "evt_" + type.replace(".", "_"), type, payload: {
  id: type.startsWith("refund") ? "rfd_test" : "pmt_test", amount: 17000, currency: "ZAR", mode: attempt?.mode || "test", status: type.endsWith("succeeded") ? "succeeded" : "failed", type: type.startsWith("refund") ? "refund" : "payment", metadata: { checkoutId: "ch_test", nowwwRequestKey: attempt?.requestKey }, ...overrides,
} })!;
const request = (body: unknown, timestamp = Math.floor(Date.now() / 1000), extra: Record<string, string> = {}) => {
  const raw = JSON.stringify(body), id = "wh_example";
  const signature = createHmac("sha256", Buffer.alloc(32, 7)).update(`${id}.${timestamp}.${raw}`).digest("base64");
  return new Request("https://nowww.co.za/api/webhooks/yoco", { method: "POST", body: raw, headers: { "webhook-id": id, "webhook-timestamp": String(timestamp), "webhook-signature": `v1,${signature}`, ...extra } });
};
const rawEvent = () => ({ id: "evt_raw", type: "payment.succeeded", payload: { id: "pmt_test", amount: 17000, currency: "ZAR", mode: "test", status: "succeeded", type: "payment", metadata: { checkoutId: "ch_test", nowwwRequestKey: attempt?.requestKey }, paymentMethodDetails: { card: { pan: "discard-me" } } } });

test("Yoco live payments require an explicit switch; bad keys fail closed", () => {
  assert.equal(env.hasPayments(), true); process.env.YOCO_SECRET_KEY = "sk_live_isolated"; assert.equal(env.hasPayments(), false);
  process.env.YOCO_LIVE_ENABLED = "true"; assert.equal(env.hasPayments(), true); process.env.YOCO_SECRET_KEY = "invalid"; assert.equal(env.hasPayments(), false);
});
test("a valid signing secret is required before opening a payment", async () => {
  delete process.env.YOCO_WEBHOOK_SECRET; await assert.rejects(payments.createYocoCheckout("booking")); assert.equal(calls.length, 0);
  for (const bad of ["whsec_garbage", "incorrect", "whsec_!!!"]) assert.equal(api.yocoWebhookKey(bad), null);
});
test("integer cents net of approved credit are bound to one checkout and a real forwarding page", async () => {
  booking.creditAppliedCents = 1000;
  const opened = await payments.createYocoCheckout("booking");
  assert.equal(calls[0].body.amount, 16000); assert.equal(calls[0].body.currency, "ZAR"); assert.equal(calls[0].key, attempt?.requestKey);
  assert.match(opened.url, /^https:\/\/nowww.co.za\/pay\/yoco\/[A-Za-z0-9_-]{32}$/);
  assert.equal(new URL(String(calls[0].body.successUrl)).searchParams.get("provider"), "yoco");
  const second = await payments.createYocoCheckout("booking"); assert.equal(second.url, opened.url); assert.equal(second.reused, true); assert.equal(calls.length, 1);
});
test("timeout retries reuse the exact persisted body/key and never rotate a payment reference", async () => {
  timeout = true; await assert.rejects(payments.createYocoCheckout("booking"), /uncertain/);
  const original = structuredClone(calls[0]); process.env.NEXT_PUBLIC_APP_URL = "https://preview.example.invalid";
  timeout = false; await payments.createYocoCheckout("booking"); assert.deepEqual(calls[1], original);
});
test("uncertain POSTs are refused before Yoco expires their idempotency keys", async () => {
  timeout = true; await assert.rejects(payments.createYocoCheckout("booking")); attempt!.createdAt = new Date(Date.now() - payments.YOCO_RETRY_WINDOW_MS - 1000);
  timeout = false; await assert.rejects(payments.createYocoCheckout("booking"), /verification/); assert.equal(calls.length, 1);
  assert.equal(events[0].status, "NEEDS_REVIEW");
});
test("switching account keys in the same mode cannot reopen an uncertain checkout", async () => {
  timeout = true; await assert.rejects(payments.createYocoCheckout("booking")); timeout = false;
  process.env.YOCO_SECRET_KEY = "sk_test_another_account"; await assert.rejects(payments.createYocoCheckout("booking"), /configuration changed/); assert.equal(calls.length, 1);
});
test("proposal/unapproved merchants, closed/other-provider orders, currencies and tiny amounts cannot charge", async () => {
  for (const change of [{ vendor: { proposalOnly: true, approvalStatus: "APPROVED" } }, { vendor: { proposalOnly: false, approvalStatus: "PENDING" } }, { paymentProvider: "stripe" }, { paymentProvider: "paystack" }, { stripeSessionId: "cs_old" }, { status: "CANCELLED" }, { paymentStatus: "PAID" }, { currency: "USD" }, { totalCents: 199 }, { totalCents: 1.5 }]) {
    const old = structuredClone(booking); Object.assign(booking, change); await assert.rejects(payments.createYocoCheckout("booking")); booking = old;
  }
  assert.equal(calls.length, 0);
});
test("credit/cancellation races fail the claim before contacting Yoco", async () => {
  beforeClaim = () => { booking.creditAppliedCents = 1000; };
  await assert.rejects(payments.createYocoCheckout("booking"), /Order changed/); assert.equal(calls.length, 0);
  beforeClaim = () => { booking.status = "CANCELLED"; };
  await assert.rejects(payments.createYocoCheckout("booking"), /Order changed/); assert.equal(calls.length, 0);
});
test("wrong amount/mode/currency and an unsafe checkout response never yield a pay link", async () => {
  for (const value of [{ amount: 1 }, { currency: "USD" }, { processingMode: "live" }, { redirectUrl: "https://c.yoco.com.evil.invalid/" }]) {
    patch = value; await assert.rejects(payments.createYocoCheckout("booking"));
  }
  assert.equal(booking.paymentStatus, "PENDING"); assert.equal(attempt?.checkoutUrl, null);
});
test("raw signatures check freshness, body integrity, rotated v1 signatures and constant-length digest", async () => {
  const req = request({ hello: "world" }), raw = await req.text();
  assert.equal(api.validYocoSignature(raw, req.headers), true);
  assert.equal(api.validYocoSignature(raw + " ", req.headers), false);
  req.headers.set("webhook-signature", "v2,aaa v1,aaa " + req.headers.get("webhook-signature")); assert.equal(api.validYocoSignature(raw, req.headers), true);
  assert.equal(api.validYocoSignature(raw, req.headers, Date.now() + 181000), false);
  req.headers.set("webhook-signature", "v1,a"); assert.equal(api.validYocoSignature(raw, req.headers), false);
});
test("unsigned, stale, malformed and oversized events cannot settle or prove delivery", async () => {
  await payments.createYocoCheckout("booking");
  assert.equal((await webhook.POST(request(rawEvent(), Math.floor(Date.now() / 1000) - 181))).status, 400);
  assert.equal((await webhook.POST(request(rawEvent(), undefined, { "webhook-signature": "v1,aaa" }))).status, 400);
  assert.equal((await webhook.POST(request({ type: "payment.succeeded" }))).status, 400);
  assert.equal((await webhook.POST(request({ junk: "x".repeat(66000) }))).status, 413);
  assert.equal(booking.paymentStatus, "PENDING"); assert.equal(heartbeat.length, 0);
});
test("matching signed payment settles once, strips card data and preserves test-mode receipt provenance", async () => {
  await payments.createYocoCheckout("booking");
  assert.equal((await webhook.POST(request(rawEvent()))).status, 200); assert.equal(booking.paymentStatus, "PAID");
  const count = ledger.length; await webhook.POST(request(rawEvent())); assert.equal(ledger.length, count);
  assert.equal(events.filter(e => e.type === "payment.succeeded").length, 1);
  assert.equal(heartbeat[0].name, "webhook:yoco:test"); assert.doesNotMatch(JSON.stringify(events), /discard-me|card|pan/);
});
test("wrong mode, currency, amount, request binding and cross-provider ownership go to review", async () => {
  await payments.createYocoCheckout("booking");
  for (const overrides of [{ amount: 1 }, { mode: "live" }, { currency: "USD" }, { metadata: { checkoutId: "ch_test", nowwwRequestKey: "other" } }]) {
    await assert.rejects(payments.handleYocoWebhook(event("payment.succeeded", overrides)), /match/);
    assert.equal(booking.paymentStatus, "PENDING");
  }
  booking.paymentProvider = "stripe"; await assert.rejects(payments.handleYocoWebhook(event()), /match/);
  assert.ok(events.every(e => e.status === "NEEDS_REVIEW"));
});
test("a processed event cannot be replayed in another mode to prove live readiness", async () => {
  await payments.createYocoCheckout("booking"); await webhook.POST(request(rawEvent()));
  const raw = rawEvent(); raw.payload.mode = "live";
  const res = await webhook.POST(request(raw)); assert.equal((await res.json()).reviewRequired, true);
  assert.ok(heartbeat.every(h => h.name !== "webhook:yoco:live"));
});
test("unrelated checkouts are ignored and webhook-before-response requests a retry", async () => {
  assert.deepEqual(await payments.handleYocoWebhook(event()), { ignored: true });
  timeout = true; await assert.rejects(payments.createYocoCheckout("booking"));
  await assert.rejects(payments.handleYocoWebhook(event()), /not yet persisted/); assert.equal(booking.paymentStatus, "PENDING");
});
test("failure followed by success can settle; failure after success cannot regress it", async () => {
  await payments.createYocoCheckout("booking"); await payments.handleYocoWebhook(event("payment.failed")); assert.equal(booking.paymentStatus, "FAILED");
  await payments.handleYocoWebhook(event()); assert.equal(booking.paymentStatus, "PAID");
  await payments.handleYocoWebhook(event("payment.failed")); assert.equal(booking.paymentStatus, "PAID");
});
test("an authenticated return is pending until the signed receipt; another account is refused", async () => {
  const opened = await payments.createYocoCheckout("booking");
  const req = new Request("https://nowww.co.za/api/checkout/yoco/confirm?booking_id=booking", { headers: { "x-nowww-user-id": "customer" } });
  let res = await confirm.GET(req); assert.equal((await res.json()).paymentStatus, "pending"); assert.equal(res.headers.get("cache-control"), "no-store");
  booking.userId = "someone_else"; assert.equal((await confirm.GET(req)).status, 404); booking.userId = "customer";
  assert.equal((await confirm.GET(new Request(req.url))).status, 401);
  await payments.handleYocoWebhook(event()); res = await confirm.GET(req); assert.equal((await res.json()).paymentStatus, "paid");
  const params = returnParams(new URLSearchParams("provider=yoco&booking_id=booking&success=true&session_id=forged"));
  assert.equal(paymentCheckUrl(params), "/api/checkout/yoco/confirm?booking_id=booking");
  assert.equal((await checkPayment(params, async () => confirm.GET(req))).status, "paid");
  assert.equal(opened.bookingId, "booking");
});
test("forwarding serves a real secure document, no redirect, account data or callback target input", async () => {
  const opened = await payments.createYocoCheckout("booking");
  const req = new Request(opened.url), params = Promise.resolve({ token: String(attempt?.linkToken) });
  const res = await forwarding.GET(req, { params });
  assert.equal(res.status, 200); assert.equal(res.headers.get("location"), null); assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  const html = await res.text(); assert.match(html, /window.location.replace/); assert.doesNotMatch(html, /noreferrer|customer|buyer@example/); assert.match(res.headers.get("content-security-policy")!, /nonce-/);
  booking.status = "CANCELLED"; assert.equal((await forwarding.GET(req, { params })).status, 404);
});
test("navigation accepts only the exact Yoco host or our opaque forwarding path", async () => {
  const opened = await payments.createYocoCheckout("booking"); assert.equal(safeCheckoutUrl(opened.url, "yoco"), opened.url);
  assert.equal(safeCheckoutUrl("https://c.yoco.com/checkout/test", "yoco"), "https://c.yoco.com/checkout/test");
  for (const url of ["https://c.yoco.com.evil.invalid/", "http://c.yoco.com/", "https://user@c.yoco.com/", "https://nowww.co.za/pay/yoco/guess", opened.url + "?next=https://evil.invalid"]) assert.throws(() => safeCheckoutUrl(url, "yoco"));
});
test("test payments cannot issue real refunds, rewards or payout balances", async () => {
  await payments.createYocoCheckout("booking"); await payments.handleYocoWebhook(event());
  assert.equal(await payments.requestYocoRefund("booking"), false); assert.equal(calls.length, 1);
  assert.equal(paidInTestMode({ paymentProvider: "yoco", yocoAttempt: { mode: "test" }, aiAgentLog: { testMode: false } }), true);
  assert.equal(paidInTestMode({ paymentProvider: "yoco", yocoAttempt: { mode: "live" }, aiAgentLog: { testMode: true } }), false);
});
test("accepted live refund remains pending until an exact full signed refund", async () => {
  process.env.YOCO_SECRET_KEY = "sk_live_isolated"; process.env.YOCO_LIVE_ENABLED = "true";
  await payments.createYocoCheckout("booking"); await payments.handleYocoWebhook(event());
  assert.equal(await payments.requestYocoRefund("booking"), false); assert.equal(booking.paymentStatus, "PAID");
  assert.equal(calls[1].body.amount, 17000); assert.equal(calls[1].key, `refund-${attempt?.requestKey}`);
  await payments.requestYocoRefund("booking"); assert.equal(calls.length, 2);
  const partial = event("refund.succeeded", { amount: 100 }); partial.id = "evt_partial";
  await assert.rejects(payments.handleYocoWebhook(partial), /full payment/); assert.equal(booking.paymentStatus, "PAID");
  await payments.handleYocoWebhook(event("refund.succeeded")); assert.equal(booking.paymentStatus, "REFUNDED");
  const count = ledger.length; await payments.handleYocoWebhook(event("refund.succeeded")); assert.equal(ledger.length, count);
  assert.equal(ledger.reduce((n, e) => n + Number(e.amountCents), 0), 0);
  const req = new Request("https://nowww.co.za/api/checkout/yoco/confirm?booking_id=booking", { headers: { "x-nowww-user-id": "customer" } });
  assert.equal((await (await confirm.GET(req)).json()).paymentStatus, "refunded");
});
test("uncertain live refunds reuse one key/body and stop before the 24-hour provider cutoff", async () => {
  process.env.YOCO_SECRET_KEY = "sk_live_isolated"; process.env.YOCO_LIVE_ENABLED = "true";
  await payments.createYocoCheckout("booking"); await payments.handleYocoWebhook(event());
  timeout = true; await payments.requestYocoRefund("booking"); const first = structuredClone(calls[1]);
  await payments.requestYocoRefund("booking"); assert.deepEqual(calls[2], first);
  attempt!.refundRequestedAt = new Date(Date.now() - payments.YOCO_RETRY_WINDOW_MS - 1000);
  timeout = false; await payments.requestYocoRefund("booking"); assert.equal(calls.length, 3); assert.equal(booking.paymentStatus, "PAID");
});
test("late payment after cancellation refunds the original credited amount and never reopens fulfilment", async () => {
  process.env.YOCO_SECRET_KEY = "sk_live_isolated"; process.env.YOCO_LIVE_ENABLED = "true"; booking.creditAppliedCents = 1000;
  await payments.createYocoCheckout("booking"); booking.status = "CANCELLED"; booking.creditAppliedCents = 0;
  await payments.handleYocoWebhook(event("payment.succeeded", { amount: 16000 }));
  assert.equal(booking.status, "CANCELLED"); assert.equal(calls[1].body.amount, 16000);
  assert.equal(ledger.find(e => e.entryType === "CHARGE")?.amountCents, 16000);
});
test("a refund delivered before settlement is retried; it cannot fabricate a paid charge", async () => {
  await payments.createYocoCheckout("booking"); await assert.rejects(payments.handleYocoWebhook(event("refund.succeeded")), /not settled/);
  assert.equal(booking.paymentStatus, "PENDING"); assert.equal(ledger.length, 0);
});
test("Yoco event validation protects schema boundaries and never retains payment method details", () => {
  for (const overrides of [{ amount: 1.2 }, { amount: -1 }, { mode: "unknown" }, { id: "../bad" }, { status: "pending" }, { currency: "zar" }]) assert.throws(() => event("payment.succeeded", overrides));
  const value = api.readYocoEvent(rawEvent())!; assert.deepEqual(Object.keys(value.payload).sort(), ["amount", "checkoutId", "currency", "id", "mode", "status", "type"].sort());
  assert.equal(api.readYocoEvent({ type: "unknown.event" }), null);
});

test("the actual checkout route and linked WhatsApp reuse the same Yoco attempt and enforce ownership", async () => {
  const req = (owner: string) => new Request("https://nowww.co.za/api/checkout", { method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": owner }, body: JSON.stringify({ bookingId: "booking", provider: "auto" }) });
  booking.userId = "another_customer"; assert.equal((await checkoutRoute.POST(req("customer"))).status, 404); assert.equal(calls.length, 0);
  booking.userId = "customer";
  const response = await checkoutRoute.POST(req("customer")); assert.equal(response.status, 200); const opened = await response.json();
  assert.equal(opened.provider, "yoco");
  const linked = await whatsappPaymentLink("customer", "booking"); assert.equal(linked.paid, false);
  if (!linked.paid) assert.equal(linked.url, opened.url);
  await assert.rejects(whatsappPaymentLink("another_customer", "booking"), /unavailable/); assert.equal(calls.length, 1);
});

test("manual booking flags without signed attempt proof cannot claim payment or refund", async () => {
  await payments.createYocoCheckout("booking");
  const req = new Request("https://nowww.co.za/api/checkout/yoco/confirm?booking_id=booking", { headers: { "x-nowww-user-id": "customer" } });
  for (const state of ["PAID", "REFUNDED", "FAILED"]) {
    booking.paymentStatus = state; assert.equal((await (await confirm.GET(req)).json()).paymentStatus, "pending");
  }
});

test("a concurrent receipt insert reads the unique-index winner and does not fail a valid replay", async () => {
  await payments.createYocoCheckout("booking"); await payments.handleYocoWebhook(event()); const count = ledger.length;
  duplicateEvent = true; await payments.handleYocoWebhook(event());
  assert.equal(booking.paymentStatus, "PAID"); assert.equal(ledger.length, count);
});

