import assert from "node:assert/strict";
import test from "node:test";
import * as nodeModule from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Who /admin/orders shows all orders to.
 *
 * GET /api/bookings returned everything only for role ADMIN or public-admin
 * demo mode. A production operator is admitted by ADMIN_EMAILS, and their
 * account role is often still USER, so getAdminSession said {ok:true} with no
 * reason, the route fell through to "self", and the operator's order screen
 * showed only the orders they had placed themselves.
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
});
delete process.env.ENTERPRISE_DEMO;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const users: Row[] = [
  { id: "op", email: "ops@nowww.invalid", name: "Operator", phone: "+27820000001", role: "USER", supabaseId: "sb-op" },
  { id: "cust", email: "cust@test.invalid", name: "Customer", phone: "+27820000002", role: "USER", supabaseId: "sb-cust" },
  { id: "other", email: "other@test.invalid", name: "Other", phone: "+27820000003", role: "USER", supabaseId: "sb-other" },
];

const bookings: Row[] = [
  { id: "b-op", userId: "op", type: "RIDE", status: "PENDING", otpCode: "1111", pickupCode: "2222" },
  { id: "b-cust", userId: "cust", type: "GROCERY", status: "ASSIGNED", otpCode: "3333", pickupCode: "4444" },
  { id: "b-other", userId: "other", type: "GROCERY", status: "PENDING", otpCode: "5555", pickupCode: "6666" },
];

/** Who the browser session cookie belongs to in the current test. */
let signedIn: Row | null = null;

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
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    if (resolved.url.endsWith("/lib/supabase/server.ts")) {
      return { url: pathToFileURL(stub).href, format: "commonjs", shortCircuit: true };
    }
    return resolved;
  },
});

Object.assign(globalThis, {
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
    booking: {
      findMany: async ({ where }: { where?: Row }) =>
        bookings.filter((b) => !where?.userId || b.userId === where.userId).map((b) => ({ ...b })),
    },
  },
});

const route = await import("../app/api/bookings/route");
const list = async () => (await route.GET(new Request("https://nowww.invalid/api/bookings"))).json();

test("an ADMIN_EMAILS operator whose role is USER sees every order, with codes stripped", async () => {
  signedIn = users[0];
  const data = await list();
  assert.equal(data.scope, "admin");
  assert.deepEqual(data.bookings.map((b: Row) => b.id).sort(), ["b-cust", "b-op", "b-other"]);
  for (const b of data.bookings as Row[]) {
    assert.equal(b.otpCode ?? null, null, "a handover code reached a bulk admin list");
    assert.equal(b.pickupCode, undefined, "a pickup code reached a bulk admin list");
  }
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
