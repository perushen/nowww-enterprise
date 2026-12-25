import assert from "node:assert/strict";
import test from "node:test";
import * as nodeModule from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * An operator's personal orders and the admin queue are separate. Every order
 * on "Your orders" must belong to the person checkout will authenticate.
 * Explicit admin scope keeps the operator queue available behind its guard.
 *
 * Isolated: no database, no Supabase, no network. Supabase is "configured" so
 * the demo paths are closed, and the one thing that cannot run outside a Next
 * request -- the cookie-bound server client getAdminSession builds -- is
 * replaced at its module seam with one that answers for the signed-in user.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ADMIN_REQUIRE_AUTH: "true",
  ADMIN_EMAILS: "ops@nowww.invalid",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.invalid",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-for-tests",
  PAYMENT_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_test_isolated",
  PAYSTACK_LIVE_ENABLED: "false",
});
delete process.env.ENTERPRISE_DEMO;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const users: Row[] = [
  { id: "op", email: "ops@nowww.invalid", name: "Operator", phone: "+27820000001", role: "USER", supabaseId: "sb-op" },
  { id: "cust", email: "cust@test.invalid", name: "Customer", phone: "+27820000002", role: "USER", supabaseId: "sb-cust" },
  { id: "other", email: "other@test.invalid", name: "Other", phone: "+27820000003", role: "USER", supabaseId: "sb-other" },
  { id: "admin", email: "admin@test.invalid", name: "Admin", phone: "+27820000004", role: "ADMIN", supabaseId: "sb-admin" },
];

const bookings: Row[] = [
  { id: "b-op", userId: "op", type: "RIDE", status:"PENDING",creditAppliedCents:0,otpCode: "1111", pickupCode: "2222" },
  { id: "b-cust", userId: "cust", type: "GROCERY", status:"ASSIGNED",creditAppliedCents:0,otpCode: "3333", pickupCode: "4444" },
  { id: "b-other", userId: "other", type: "GROCERY", status:"PENDING",creditAppliedCents:0,otpCode: "5555", pickupCode: "6666" },
];

/** Who the browser session cookie belongs to in the current test. */
let signedIn: Row | null = null;
let providerCalls: string[] = [];
let bookingReads = 0;

// Node 22.15+ ships module.registerHooks; the installed @types/node predates it.
type Resolved = { url: string; format?: string; shortCircuit?: boolean };
type ResolveHook = (
  specifier: string,
  context: unknown,
  nextResolve: (specifier: string, context: unknown) => Resolved,
) => Resolved;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };

const stubDir = mkdtempSync(join(tmpdir(), "nowww-admin-scope-"));
const stub = join(stubDir, "supabase-server.cjs");
writeFileSync(stub, "exports.createClient = async () => globalThis.__nowwwSupabaseServer();\n");
const paymentStub = join(stubDir, "paystack-checkout.cjs");
writeFileSync(paymentStub, "exports.createPaystackCheckout = async (id) => globalThis.__nowwwCheckout(id);\n");
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    if (resolved.url.endsWith("/lib/supabase/server.ts")) {
      return { url: pathToFileURL(stub).href, format: "commonjs", shortCircuit: true };
    }
    if (resolved.url.endsWith("/lib/paystack-payments.ts")) {
      return { url: pathToFileURL(paymentStub).href, format: "commonjs", shortCircuit: true };
    }
    return resolved;
  },
});

Object.assign(globalThis, {
  __nowwwCheckout: async (id: string) => {
    providerCalls.push(id);
    return { url: "https://checkout.paystack.com/isolated", testMode: true };
  },
  __nowwwSupabaseServer: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: signedIn ? { email: signedIn.email, email_confirmed_at: "2026-01-01T00:00:00Z" } : null },
      }),
    },
  }),
  supabaseAuth: {
    fromCookies: async () =>
      signedIn ? { id: String(signedIn.supabaseId), email: String(signedIn.email), emailConfirmed: true } : null,
    fromToken: async () => null,
  },
  prisma: {
    user: {
      findFirst: async ({ where }: { where: Row }) => users.find((u) => u.supabaseId === where.supabaseId) ?? null,
      findUnique: async ({ where }: { where: Row }) => users.find((u) => u.id === where.id) ?? null,
    },
    paymentEvent:{findFirst:async()=>null,findMany:async()=>[]},
    booking: {
      findMany: async ({ where }: { where?: Row }) => {
        bookingReads++;
        return bookings.filter((b) => !where?.userId || b.userId === where.userId).map((b) => ({ ...b }));
      },
      findUnique: async ({ where }: { where: Row }) => bookings.find((b) => b.id === where.id) ?? null,
    },
    $queryRaw: async () => [{ count: 1, windowEnd: new Date(Date.now() + 60000) }],
    $executeRaw: async () => 0,
  },
});

const route = await import("../app/api/bookings/route");
const checkout = await import("../app/api/checkout/route");
const list = async (scope?: string) => (await route.GET(new Request("https://nowww.invalid/api/bookings" + (scope ? "?scope=" + scope : "")))).json();

test("an ADMIN_EMAILS operator explicitly requesting the admin queue sees every order, with codes stripped", async () => {
  signedIn = users[0];
  const data = await list("admin");
  assert.equal(data.scope, "admin");
  assert.deepEqual(data.bookings.map((b: Row) => b.id).sort(), ["b-cust", "b-op", "b-other"]);
  for (const b of data.bookings as Row[]) {
    assert.equal(b.otpCode ?? null, null, "a handover code reached a bulk admin list");
    assert.equal(b.pickupCode, undefined, "a pickup code reached a bulk admin list");
  }
});

test("the same operator's personal order list contains only their own orders", async () => {
  signedIn = users[0];
  for (const scope of [undefined, "self"]) {
    const data = await list(scope);
    assert.equal(data.scope, "self");
    assert.deepEqual(data.bookings.map((b: Row) => b.id), ["b-op"]);
  }
});

test("a role ADMIN gets an admin queue only when requested", async () => {
  signedIn = users[3];
  assert.deepEqual((await list()).bookings, []);
  assert.equal((await list("admin")).bookings.length, 3);
});

test("customers and anonymous callers cannot opt into the admin queue", async () => {
  for (const user of [users[1], null]) {
    signedIn = user;
    const before = bookingReads;
    const res = await route.GET(new Request("https://nowww.invalid/api/bookings?scope=admin"));
    assert.equal(res.status, user ? 403 : 401);
    assert.equal(bookingReads, before);
  }
});

test("invalid scope is refused before listing any orders", async () => {
  const before = bookingReads;
  const res = await route.GET(new Request("https://nowww.invalid/api/bookings?scope=all"));
  assert.equal(res.status, 400);
  assert.equal(bookingReads, before);
});

test("an operator's listed order reaches checkout; somebody else's still cannot", async () => {
  signedIn = users[0];
  providerCalls = [];
  const data = await list();
  const pay = (bookingId: string) => checkout.POST(new Request("https://nowww.invalid/api/checkout", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ bookingId, provider: "paystack" }),
  }));
  const own = await pay(data.bookings[0].id);
  assert.equal(own.status, 200);
  assert.equal((await own.json()).url, "https://checkout.paystack.com/isolated");
  assert.equal((await pay("b-cust")).status, 404);
  assert.deepEqual(providerCalls, ["b-op"]);
});

test("a plain customer still sees only their own orders", async () => {
  signedIn = users[1];
  const data = await list();
  assert.equal(data.scope, "self");
  assert.deepEqual(data.bookings.map((b: Row) => b.id), ["b-cust"]);
});

test("nobody signed in sees nothing", async () => {
  signedIn = null;
  const data = await list();
  assert.equal(data.scope, "anonymous");
  assert.deepEqual(data.bookings, []);
});
