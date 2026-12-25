import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database, no auth service. Proves that a native client can
// authenticate with a bearer token, and that the bearer path is held to exactly
// the same bar as the cookie path rather than being a softer way in.
Object.assign(process.env, {
  NODE_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.invalid",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-for-tests",
  ENTERPRISE_DEMO: "true",
});
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

/** A shape that passes the local structural check without being a real JWT. */
const TOKEN = "header.payload.signature";

let subject: { id: string; email: string; emailConfirmed: boolean } | null;
let authError: string | null;
let cookieUser: { id: string; email: string; emailConfirmed: boolean } | null;
let cookieThrows: boolean;
let users: Row[];
let tokensSeen: string[];

function reset() {
  subject = { id: "sb-driver", email: "driver@test.invalid", emailConfirmed: true };
  authError = null;
  cookieUser = null;
  cookieThrows = false;
  users = [{ id: "driver", email: "driver@test.invalid", name: "General", phone: "+27821111111", role: "DRIVER", supabaseId: "sb-driver" }];
  tokensSeen = [];
}
reset();

Object.assign(globalThis, {
  prisma: {
    user: {
      findFirst: async ({ where }: { where: Row }) =>
        users.find((u) => u.supabaseId === where.supabaseId) ?? null,
      findUnique: async ({ where }: { where: Row }) =>
        users.find((u) => u.id === where.id || u.email === where.email) ?? null,
    },
  },
});

// The auth service, stubbed through the seam in lib/supabase/verify.ts.
Object.assign(globalThis, {
  supabaseAuth: {
    fromCookies: async () => {
      if (cookieThrows) throw new Error("Auth service unreachable");
      return cookieUser;
    },
    fromToken: async (token: string) => {
      tokensSeen.push(token);
      if (authError) return null;
      return subject;
    },
  },
});

const { resolveIdentity } = await import("../lib/auth/identity");

const request = (headers: Record<string, string> = {}) =>
  new Request("https://nowww.invalid/api/drivers/me", { headers });

const bearer = (token = TOKEN) => request({ authorization: `Bearer ${token}` });

test("a native client authenticates with a bearer token", async () => {
  reset();
  const identity = await resolveIdentity(bearer());
  assert.equal(identity?.userId, "driver");
  assert.equal(identity?.role, "DRIVER");
  assert.equal(identity?.mode, "supabase");
  assert.deepEqual(tokensSeen, [TOKEN], "the token is verified with the auth service, not decoded locally");
});

test("the scheme is matched case-insensitively but nothing else is accepted", async () => {
  reset();
  assert.ok(await resolveIdentity(request({ authorization: `bearer ${TOKEN}` })));
  reset();
  assert.equal(await resolveIdentity(request({ authorization: `Basic ${TOKEN}` })), null);
  reset();
  assert.equal(await resolveIdentity(request({ authorization: TOKEN })), null);
  assert.deepEqual(tokensSeen, [], "a non-bearer header never reaches the auth service");
});

test("an unconfirmed email is refused, exactly as on the cookie path", async () => {
  reset();
  subject!.emailConfirmed = false;
  assert.equal(await resolveIdentity(bearer()), null);
});

test("a rejected token is refused", async () => {
  reset();
  authError = "invalid JWT";
  assert.equal(await resolveIdentity(bearer()), null);
});

test("a verified subject with no local account is not an actor", async () => {
  reset();
  users = [];
  assert.equal(await resolveIdentity(bearer()), null);
});

test("a subject is never matched on email, only on the auth service identifier", async () => {
  reset();
  // Same address, different subject: an account taken over at the auth service
  // must not inherit the local account.
  subject = { id: "sb-someone-else", email: "driver@test.invalid", emailConfirmed: true };
  assert.equal(await resolveIdentity(bearer()), null);
});

test("a malformed token is rejected before the auth service is called", async () => {
  for (const bad of ["", "   ", "not-a-jwt", "only.two", "a.b.c.d", "x".repeat(4100)]) {
    reset();
    assert.equal(await resolveIdentity(request({ authorization: `Bearer ${bad}` })), null, bad.slice(0, 12));
    assert.deepEqual(tokensSeen, [], "no round trip for something that cannot be a token");
  }
});

test("a cookie session still wins when both are present", async () => {
  reset();
  cookieUser = { id: "sb-driver", email: "driver@test.invalid", emailConfirmed: true };
  const identity = await resolveIdentity(bearer());
  assert.equal(identity?.userId, "driver");
  assert.deepEqual(tokensSeen, [], "the bearer path is not consulted when a session already resolved");
});

test("an auth service outage fails closed and never tries the bearer path", async () => {
  reset();
  cookieThrows = true;
  assert.equal(await resolveIdentity(bearer()), null);
  assert.deepEqual(tokensSeen, []);
});

test("a bearer token is ignored when the auth service is not configured", async () => {
  reset();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // With auth unconfigured this falls through to the demo policy, which is
  // itself closed in production. A token must not open a side door.
  assert.equal(await resolveIdentity(bearer()), null);
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = key;
});

test("demo headers are still ignored while a real auth service is configured", async () => {
  reset();
  assert.equal(await resolveIdentity(request({ "x-nowww-user-id": "driver" })), null);
  assert.equal(await resolveIdentity(request({ "x-nowww-email": "driver@test.invalid" })), null);
});


test("explicit private bearer mode never lets an ambient cookie override the native actor", async () => {
  reset();
  cookieUser = {id:"sb-other",email:"other@test.invalid",emailConfirmed:true};
  users.push({id:"other",email:"other@test.invalid",name:"Other",phone:"",role:"USER",supabaseId:"sb-other"});
  const identity=await resolveIdentity(request({authorization:`Bearer ${TOKEN}`,"x-nowww-auth-mode":"bearer"}));
  assert.equal(identity?.userId,"driver");
  assert.deepEqual(tokensSeen,[TOKEN]);
});
test("explicit bearer mode never falls back to cookie or demo",async()=>{
  reset();cookieUser=subject;authError="invalid";
  assert.equal(await resolveIdentity(request({authorization:`Bearer ${TOKEN}`,"x-nowww-auth-mode":"bearer"})),null);
  reset();cookieUser=subject;
  assert.equal(await resolveIdentity(request({"x-nowww-auth-mode":"bearer"})),null);
  assert.equal(await resolveIdentity(request({"x-nowww-auth-mode":"unknown"})),null);
});
