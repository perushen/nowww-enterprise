import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// Actual route/store, isolated identity and database seams; no provider calls.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NEXT_PUBLIC_SUPABASE_URL: "https://synthetic-preferences.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public-key" });
delete process.env.VERCEL_ENV;
delete process.env.NEXT_PUBLIC_NOWWW_DEPLOYMENT_ENV;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

type Row = { id: string; supabaseId: string; email: string; name: string; phone: string; role: string; address: Record<string, unknown> };
type Where = { id?: string; supabaseId?: string; role?: string };
let rows: Row[];
let subject: string | null;
let writes: number;
let events: string[];
let limited: boolean;
let lockEffect: (() => void) | undefined;
let writeEffect: (() => void) | undefined;
const copy = <T,>(value: T): T => structuredClone(value);
const matches = (row: Row, where: Where) => Object.entries(where).every(([key, value]) => row[key as keyof Row] === value);
function reset() {
  rows = ["USER", "VENDOR", "DRIVER", "ADMIN"].map((role, index) => ({ id: `u${index}`, supabaseId: `s${index}`, email: `u${index}@test.invalid`, name: role, phone: `pending:s${index}`, role,
    address: { city: "Durban", marketing: true, lat: -29.8, lng: 31, onboarding: { declarations: { accepted: true } } } }));
  subject = "s0"; writes = 0; events = []; limited = false; lockEffect = undefined; writeEffect = undefined;
}
reset();
beforeEach(reset);
const db = {
  user: {
    findFirst: async ({ where, select }: { where: Where; select?: { address: boolean } }) => {
      if (select) { assert.deepEqual(select, { address: true }); events.push("read-address"); }
      const row = rows.find(row => matches(row, where));
      return row ? select ? { address: copy(row.address) } : copy(row) : null;
    },
    findUnique: async ({ where }: { where: Where }) => { const row = rows.find(row => matches(row, where)); return row ? copy(row) : null; },
    updateMany: async ({ where, data }: { where: Where; data: { address: Record<string, unknown> } }) => {
      assert.deepEqual(Object.keys(data), ["address"]);
      assert.deepEqual(where, { id: "u0", supabaseId: "s0", role: "USER" });
      writeEffect?.();
      const row = rows.find(row => matches(row, where));
      if (!row) return { count: 0 };
      events.push("write-address"); writes++; row.address = copy(data.address); return { count: 1 };
    },
  },
  $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
    const text = sql.join("?");
    if (text.includes('INSERT INTO "RateLimitCounter"')) return [{ count: limited ? 61 : 1, windowEnd: new Date(Date.now() + 60_000) }];
    assert.match(text, /SELECT "id" FROM "User"/);
    assert.match(text, /"supabaseId" = .*"role" = 'USER' FOR UPDATE/);
    assert.deepEqual(values, ["u0", "s0"]);
    events.push("lock-user"); lockEffect?.(); return [];
  },
  $executeRaw: async () => 0,
};
Object.assign(globalThis, { prisma: { ...db, $transaction: async (run: (tx: typeof db) => Promise<unknown>) => {
  const before = copy(rows);
  try { return await run(db); } catch (error) { rows = before; throw error; }
} }, supabaseAuth: {
  fromCookies: async () => subject ? { id: subject, email: `${subject}@test.invalid`, emailConfirmed: true } : null,
  fromToken: async () => null,
} });
const api = await import("../app/api/noah/preferences/route");
const { emptyCustomerProfile } = await import("../lib/noah-customer-profile");
const { mayPersonalise } = await import("../lib/noah-customer-profile-store");
const origin = "https://nowww.invalid";
function request(method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/noah/preferences`, { method, headers: { origin, "content-type": "application/json", ...headers }, ...(method !== "GET" ? { body: JSON.stringify(body) } : {}) });
}
function update(operation: unknown, expectedUpdatedAt: string | null = null) { return api.PATCH(request("PATCH", { customerId: "u0", operation, expectedUpdatedAt })); }
async function save() {
  const response = await update({ op: "update", enabled: true, answers: { household: 4, budget: 500, pantry: ["rice"] } });
  assert.equal(response.status, 200); return (await response.json()).profile;
}
const noStore = (response: Response) => assert.equal(response.headers.get("cache-control"), "no-store");

test("GET returns only default preferences, never sibling address, identity or coordinates", async () => {
  const response = await api.GET(request()); noStore(response);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { customerId: "u0", profile: emptyCustomerProfile() });
  assert.equal(writes, 0);
});

test("anonymous, merchant, driver and admin accounts cannot use customer memory", async () => {
  for (const account of [null, "s1", "s2", "s3"]) {
    subject = account;
    for (const response of [await api.GET(request()), await update({ op: "update", enabled: true }), await api.DELETE(request("DELETE", { customerId: "u0", expectedUpdatedAt: null }))]) {
      assert.equal(response.status, 401); noStore(response);
    }
  }
  assert.equal(writes, 0); assert.ok(!events.includes("lock-user"));
});

test("demo identity is explicitly refused even when local demo headers resolve a real row", async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    const response = await api.GET(request("GET", undefined, { "x-nowww-user-id": "u0" }));
    assert.equal(response.status, 401); noStore(response);
    assert.equal(mayPersonalise({ userId: "u0", supabaseId: "s0", role: "USER", mode: "demo" }), false);
  } finally { process.env.NEXT_PUBLIC_SUPABASE_URL = "https://synthetic-preferences.supabase.co"; }
});

test("writes refuse cross-origin, originless and non-JSON requests before touching profile data", async () => {
  for (const headers of [{ origin: "https://evil.invalid" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "content-type": "text/plain" }] as Record<string, string>[]) {
    const response = await api.PATCH(request("PATCH", { operation: { op: "update", enabled: true }, expectedUpdatedAt: null }, headers));
    assert.equal(response.status, 403); noStore(response);
  }
  const originless = new Request(`${origin}/api/noah/preferences`, { method: "DELETE", headers: { "content-type": "application/json", cookie: "synthetic-session" }, body: JSON.stringify({ expectedUpdatedAt: null }) });
  assert.equal((await api.DELETE(originless)).status, 403);
  assert.equal(writes, 0); assert.ok(!events.includes("lock-user"));
});

test("shared rate limiting blocks reads and writes without profile mutation", async () => {
  limited = true;
  for (const response of [await api.GET(request()), await update({ op: "update", enabled: true })]) {
    assert.equal(response.status, 429); noStore(response); assert.ok(response.headers.has("retry-after"));
  }
  assert.equal(writes, 0);
});

test("malformed envelopes, protected keys, invalid enums and oversized bodies fail closed", async () => {
  for (const body of [null, [], { operation: { op: "update", enabled: true } }, { operation: { op: "update", enabled: true }, expectedUpdatedAt: null, userId: "u1" },
    { operation: { op: "update", enabled: true, answers: { household: 0 } }, expectedUpdatedAt: null },
    { operation: { op: "update", enabled: true, answers: { diet: "certified" } }, expectedUpdatedAt: null },
    { operation: { op: "update", enabled: true, answers: { neighbourhood: "12 Secret Road" } }, expectedUpdatedAt: null },
    { operation: { op: "update", enabled: true, answers: { budget: 0.5 } }, expectedUpdatedAt: null },
    { operation: { op: "update", enabled: true, answers: { neighbourhood: "x".repeat(4100) } }, expectedUpdatedAt: null }]) {
    const response = await api.PATCH(request("PATCH", body && typeof body === "object" && !Array.isArray(body) ? { customerId: "u0", ...body } : body)); assert.equal(response.status, 400); noStore(response);
  }
  const malformed = new Request(`${origin}/api/noah/preferences`, { method: "PATCH", headers: { origin, "content-type": "application/json" }, body: "{" });
  assert.equal((await api.PATCH(malformed)).status, 400);
  assert.equal(writes, 0);
});

test("explicit personalisation consent preserves siblings and does not opt into offers", async () => {
  const sibling = copy(rows[0].address);
  const profile = await save();
  assert.equal(profile.enabled, true); assert.equal(profile.offersConsent, false);
  assert.ok(profile.consentAt); assert.ok(profile.updatedAt);
  assert.deepEqual(profile.answers, { household: 4, budget: 500, pantry: ["rice"] });
  assert.deepEqual({ ...rows[0].address, noahProfile: undefined }, { ...sibling, noahProfile: undefined });
  assert.deepEqual(events.filter(event => ["lock-user", "read-address", "write-address"].includes(event)), ["lock-user", "read-address", "write-address"]);
});

test("answers and offers cannot enable memory without explicit personalisation consent", async () => {
  for (const operation of [{ op: "update", answers: { household: 4 } }, { op: "update", offersConsent: true }, { op: "update", enabled: false, offersConsent: true }]) {
    assert.equal((await update(operation)).status, 400);
  }
  assert.equal(writes, 0); assert.equal(Object.hasOwn(rows[0].address, "noahProfile"), false);
});

test("offer consent is separately controllable and disable clears preferences and both consent flags", async () => {
  const saved = await save();
  const response = await update({ op: "update", offersConsent: true }, saved.updatedAt);
  assert.equal(response.status, 200); const offered = (await response.json()).profile;
  assert.equal(offered.offersConsent, true); assert.equal(offered.consentAt, saved.consentAt);
  assert.ok(offered.updatedAt > saved.updatedAt);
  const disabled = await update({ op: "disable" }, offered.updatedAt);
  assert.equal(disabled.status, 200); const profile = (await disabled.json()).profile;
  assert.equal(profile.enabled, false); assert.equal(profile.offersConsent, false); assert.equal(profile.consentAt, null);
  assert.deepEqual(profile.answers, {}); assert.deepEqual(profile.skipped, []);
  assert.equal(rows[0].address.marketing, true, "existing marketing preference is a separate decision");
});

test("stale optimistic tokens cannot replace a more recent saved profile", async () => {
  const saved = await save(); const snapshot = copy(rows[0].address); const before = writes;
  const response = await update({ op: "update", answers: { household: 8 } }, null);
  assert.equal(response.status, 409); noStore(response);
  assert.deepEqual(rows[0].address, snapshot); assert.equal(writes, before);
  assert.equal((await update({ op: "update", answers: { household: 8 } }, saved.updatedAt)).status, 200);
});

test("DELETE removes only memory, refuses stale deletion and is repeatable when already absent", async () => {
  const saved = await save(); const before = writes;
  assert.equal((await api.DELETE(request("DELETE", { customerId: "u0", expectedUpdatedAt: null }))).status, 409); assert.equal(writes, before);
  const response = await api.DELETE(request("DELETE", { customerId: "u0", expectedUpdatedAt: saved.updatedAt }));
  assert.equal(response.status, 200); noStore(response);
  assert.deepEqual(await response.json(), { profile: emptyCustomerProfile() });
  assert.equal(Object.hasOwn(rows[0].address, "noahProfile"), false);
  assert.equal(rows[0].address.city, "Durban"); assert.equal(rows[0].address.marketing, true);
  assert.equal((await api.DELETE(request("DELETE", { customerId: "u0", expectedUpdatedAt: null }))).status, 200);
  assert.equal((await api.DELETE(request("DELETE", { customerId: "u0", operation: { op: "delete" }, expectedUpdatedAt: null }))).status, 400);
});

test("the store rereads after locking and preserves siblings updated before the lock completes", async () => {
  lockEffect = () => { rows[0].address.city = "Cape Town"; rows[0].address.onboarding = { declarations: { accepted: false } }; };
  await save(); assert.equal(rows[0].address.city, "Cape Town");
  assert.deepEqual(rows[0].address.onboarding, { declarations: { accepted: false } });
});

test("role changes after identity resolution or before conditional update cannot save memory", async () => {
  lockEffect = () => { rows[0].role = "VENDOR"; };
  assert.equal((await update({ op: "update", enabled: true })).status, 404); assert.equal(writes, 0);
  lockEffect = undefined; rows[0].role = "USER";
  writeEffect = () => { rows[0].role = "VENDOR"; };
  assert.equal((await update({ op: "update", enabled: true })).status, 404); assert.equal(writes, 0);
});

test("future or malformed stored records remain disabled and do not leak their unknown fields", async () => {
  for (const stored of [{ version: 2, enabled: true, secret: "not-for-response" }, { ...emptyCustomerProfile(), enabled: true }, "invalid"]) {
    rows[0].address.noahProfile = stored;
    const response = await api.GET(request()); assert.equal(response.status, 200); noStore(response);
    assert.deepEqual(await response.json(), { customerId: "u0", profile: emptyCustomerProfile() });
  }
});


test("stale forms from another signed-in account cannot create or delete even a null-version profile", async () => {
  for (const customerId of [undefined, null, "u1", "", 0]) {
    for (const method of ["PATCH", "DELETE"] as const) {
      const body = { customerId, expectedUpdatedAt: null, ...(method === "PATCH" ? { operation: { op: "update", enabled: true } } : {}) };
      const response = await api[method](request(method, body));
      assert.equal(response.status, 409); noStore(response);
    }
  }
  assert.equal(writes, 0); assert.ok(!events.includes("lock-user"));
  assert.equal(Object.hasOwn(rows[0].address, "noahProfile"), false);
});
