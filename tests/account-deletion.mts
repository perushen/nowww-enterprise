import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

Object.assign(process.env, {
  NODE_ENV: "test", NEXT_PUBLIC_SUPABASE_URL: "https://auth.test.invalid", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-key",
});
type Row = { reference: string; status: string; createdAt: Date; data: { raisedById: string; subject: string; category: string; messages: { create: { authorId: string; body: string } } } };
type Query = { where: { raisedById: string; subject: string; category: string; status?: { in: string[] }; messages: { some: { authorId: string; body: string } } }; select: Record<string, true> };
const rows: Row[] = [];
let writesUnavailable = false;
let cookieAccount: string | null = null;
let tx: Promise<unknown> = Promise.resolve();
let failSerialization = false;
let forbiddenServerFetch = 0;
globalThis.fetch = async () => { forbiddenServerFetch++; throw new Error("No network in this test"); };

const record = ({ reference, status, createdAt }: Row) => ({ reference, status, createdAt });
const subject = (id: string) => ({ id, email: `${id}@test.invalid`, emailConfirmed: true });
const cases = {
  findFirst: async ({ where, select }: Query) => {
    assert.deepEqual(Object.keys(select).sort(), ["createdAt", "reference", "status"]);
    const row = rows.findLast(r => r.data.raisedById === where.raisedById && r.data.subject === where.subject &&
      r.data.category === where.category && (!where.status || where.status.in.includes(r.status)) &&
      r.data.messages.create.authorId === where.messages.some.authorId && r.data.messages.create.body === where.messages.some.body);
    return row ? record(row) : null;
  },
  create: async ({ data }: { data: Row["data"] & { reference: string } }) => {
    if (writesUnavailable) throw new Error("storage detail must not escape");
    assert.equal(data.raisedById, data.messages.create.authorId);
    assert.match(data.reference, /^NW-[A-Z2-9]{6}$/);
    const row = { reference: data.reference, status: "OPEN", createdAt: new Date(), data };
    rows.push(row);
    return record(row);
  },
};

Object.assign(globalThis, {
  supabaseAuth: {
    fromCookies: async () => cookieAccount ? subject(cookieAccount) : null,
    fromToken: async (token: string) => /^fixture\.(alice|bob)\.sig$/.test(token) ? subject(token.split(".")[1]) : null,
  },
  prisma: {
    user: { findFirst: async ({ where }: { where: { supabaseId: string } }) =>
      ({ id: `local-${where.supabaseId}`, role: "USER", supabaseId: where.supabaseId }) },
    supportCase: cases,
    $transaction: (run: (db: { supportCase: typeof cases }) => Promise<unknown>, options: { isolationLevel: string }) => {
      assert.equal(options.isolationLevel, "Serializable");
      const runOnce = tx.then(async () => {
        if (failSerialization) { failSerialization = false; throw Object.assign(new Error("Conflict"), { code: "P2034" }); }
        return run({ supportCase: cases });
      });
      tx = runOnce.catch(() => {});
      return runOnce;
    },
  },
});

const { GET, POST } = await import("../app/api/me/account-deletion/route");
const req = (user?: string, body?: unknown, origin?: string) => new Request("https://nowww.test.invalid/api/me/account-deletion", {
  method: body === undefined ? "GET" : "POST",
  headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer fixture.${user}.sig` } : {}), ...(origin ? { origin } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test("deletion initiation requires verified sign-in, same origin for cookie clients and exact confirmation", async () => {
  assert.equal((await GET(req())).status, 401);
  assert.equal((await POST(req(undefined, { confirmed: true }))).status, 401);
  assert.equal((await POST(req("forged", { confirmed: true }))).status, 401);
  assert.equal((await POST(req("alice", null))).status, 400);
  assert.equal((await POST(req("alice", { confirmed: false }))).status, 400);
  assert.equal((await POST(req("alice", { confirmed: true, userId: "local-bob" }))).status, 400);
  cookieAccount = "bob";
  try {
    assert.equal((await POST(req(undefined, { confirmed: true }, "https://other.test.invalid"))).status, 403);
    assert.equal((await POST(req("forged", { confirmed: true }))).status, 401, "never fall back to a different cookie user");
  } finally { cookieAccount = null; }
  assert.equal(rows.length, 0);
});

test("simultaneous submissions and a serialization retry preserve one case and one private receipt", async () => {
  failSerialization = true;
  cookieAccount = "bob";
  let responses: Response[];
  try {
    responses = await Promise.all([POST(req("alice", { confirmed: true })), POST(req("alice", { confirmed: true }))]);
  } finally { cookieAccount = null; }
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 201]);
  assert.ok(responses.every(r => r.headers.get("cache-control")?.includes("no-store")));
  const payloads = await Promise.all(responses.map(r => r.json()));
  assert.deepEqual(payloads[0], payloads[1]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].data.raisedById, "local-alice");
  assert.equal(rows[0].data.subject, "Account deletion request");
  assert.deepEqual(await (await GET(req("alice"))).json(), payloads[0]);
  assert.deepEqual(await (await GET(req("bob"))).json(), { request: null });
  assert.equal(forbiddenServerFetch, 0);
});

test("a storage failure cannot claim a receipt or reveal backend details", async () => {
  writesUnavailable = true;
  try {
    const response = await POST(req("bob", { confirmed: true }));
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.match(payload.error, /could not confirm/i);
    assert.doesNotMatch(payload.error, /storage detail/i);
    assert.equal("request" in payload, false);
  } finally { writesUnavailable = false; }
});

test("native Account links to the private screen and does not substitute a mailto or contact form", () => {
  const account = readFileSync(new URL("../mobile/app/account.tsx", import.meta.url), "utf8");
  const native = readFileSync(new URL("../mobile/app/privacy.tsx", import.meta.url), "utf8");
  assert.match(account, /router\.push\("\/privacy"\)/);
  assert.match(native, /const ENDPOINT = "\/api\/me\/account-deletion"/);
  assert.match(native, /Submit deletion request/);
  assert.match(native, /does not immediately delete your account/);
  assert.doesNotMatch(native, /mailto:/);
});
