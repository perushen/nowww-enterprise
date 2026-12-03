import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOAH_QUOTE_SECRET: "synthetic-support-action-key-longer-than-32" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
type Row = Record<string, unknown>;
const cases = new Map<string, Row>();
let events: Row[] = [];
let writes = 0, failAudit = false;
const users = Object.fromEntries(["owner", "other", "operator"].map(id => [id, { id, name: id, email: "private@example.invalid", phone: "private", role: id === "operator" ? "ADMIN" : "USER" }]));
const selectCase = (row: Row, select?: Row) => select ? Object.fromEntries(Object.keys(select).map(key => [key, row[key]])) : row;
let reference = 0;
const delegate = {
  findFirst: async ({ where, select }: { where: Row; select?: Row }) => {
    const result = cases.get(String(where.id));
    return result && result.raisedById === where.raisedById ? selectCase(result, select) : null;
  },
  create: async ({ data, select }: { data: Row; select?: Row }) => {
    const id = String(data.id ?? "legacy-case");
    if (cases.has(id)) throw Object.assign(new Error("duplicate"), { code: "P2002" });
    const value = { ...data, id, reference: `NW-${String(++reference).padStart(6, "2")}`, status: "OPEN", createdAt: new Date() };
    cases.set(id, value); writes++;
    return selectCase(value, select);
  },
};
const database = {
  user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id)] ?? null },
  supportCase: delegate,
  notification: { upsert: async ({ create }: { create: Row }) => create },
  booking: { findUnique: async ({ where }: { where: Row }) => where.id === "own_order" ? { userId: "owner", vendor: null, driver: null } : where.id === "other_order" ? { userId: "other", vendor: null, driver: null } : null },
  bookingEvent: { create: async ({ data }: { data: Row }) => { if (failAudit) throw new Error("synthetic audit unavailable"); events.push(data); return data; } },
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
    const before = new Map(cases), beforeEvents = [...events];
    try { return await fn(database); }
    catch (error) { if (!(error instanceof Error && (error as Error & { code?: string }).code === "P2002")) { cases.clear(); for (const [id, value] of before) cases.set(id, value); events = beforeEvents; } throw error; }
  },
};
Object.assign(globalThis, { prisma: database });
const { POST, GET } = await import("../app/api/agent/support/route");
const { POST: chat } = await import("../app/api/agent/order/route");
const { prepareSupportAction, supportRequest } = await import("../lib/noah/support-action");
const { resetRateLimits } = await import("../lib/rate-limit");
const { resolveIdentity } = await import("../lib/auth/identity");
const request = (body: unknown, owner = "owner", headers: Record<string, string> = {}) => new Request("http://localhost/api/agent/support", { method: "POST", headers: { ...(owner ? { "x-nowww-user-id": owner } : {}), "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const args = { category: "REFUND", subject: "Wrong item received", body: "I received the wrong item and would like someone to review it.", bookingId: "own_order" };
async function draft() { resetRateLimits(); const result = await POST(request({ operation: "prepare", args })); assert.equal(result.status, 200); return (await result.json()).draft; }

test("support preparation is read-only; edits are signed and explicit confirmation is required", async () => {
  cases.clear(); writes = 0;
  const review = await draft();
  assert.equal(writes, 0);
  const unconfirmed = await POST(request({ operation: "confirm", token: review.token }));
  assert.equal(unconfirmed.status, 428);
  assert.equal(writes, 0);
  const edited = await POST(request({ operation: "prepare", args: { ...args, body: "The corrected detail should be in the signed report." } }));
  const updated = (await edited.json()).draft;
  assert.notEqual(updated.operationId, review.operationId);
  const confirmed = await POST(request({ operation: "confirm", token: updated.token, confirmed: true }));
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).receipt.operationId, updated.operationId);
  assert.equal(cases.size, 1);
  assert.equal(events.length, 1);
  assert.equal((cases.get(updated.operationId)?.messages as { create: { body: string } }).create.body, "The corrected detail should be in the signed report.");
  assert.equal(cases.get(updated.operationId)?.severity, "HIGH");
});

test("repeated exact confirmation creates one case and one audit; recovery reads original receipt", async () => {
  cases.clear(); events = [];
  const review = await draft();
  const body = { operation: "confirm", token: review.token, confirmed: true };
  const first = await POST(request(body));
  assert.equal(first.status, 200);
  const firstReceipt = (await first.json()).receipt;
  const retry = await POST(request(body));
  assert.equal(retry.status, 200);
  assert.deepEqual((await retry.json()).receipt, firstReceipt);
  assert.equal(cases.size, 1); assert.equal(events.length, 1);
  const recovered = await GET(new Request("http://localhost/api/agent/support?operationId=" + review.operationId, { headers: { "x-nowww-user-id": "owner" } }));
  assert.equal(recovered.headers.get("cache-control"), "no-store");
  assert.deepEqual((await recovered.json()).receipt, firstReceipt);
  const stranger = await GET(new Request("http://localhost/api/agent/support?operationId=" + review.operationId, { headers: { "x-nowww-user-id": "other" } }));
  assert.equal(stranger.status, 404);
  assert.doesNotMatch(await stranger.text(), /NW-|Wrong item|corrected detail/);
});

test("signature, owner, expiry, role and resource cannot be overridden by client arguments", async () => {
  const review = await draft();
  for (const [body, user, expected] of [
    [{ operation: "confirm", token: review.token, confirmed: true }, "other", 403],
    [{ operation: "confirm", token: review.token + "tampered", confirmed: true }, "owner", 400],
    [{ operation: "confirm", token: review.token, confirmed: true, args: { ...args, bookingId: "other_order" } }, "owner", 400],
    [{ operation: "prepare", args: { ...args, bookingId: "other_order" } }, "owner", 404],
    [{ operation: "prepare", args }, "operator", 403],
    [{ operation: "prepare", args }, "", 401],
  ] as const) {
    resetRateLimits();
    assert.equal((await POST(request(body, user))).status, expected);
  }
  const realNow = Date.now;
  try { Date.now = () => realNow() + 11 * 60_000; resetRateLimits(); assert.equal((await POST(request({ operation: "confirm", token: review.token, confirmed: true }))).status, 409); }
  finally { Date.now = realNow; }
});

test("failed required audit rolls back the support report and a retry remains safe", async () => {
  cases.clear(); events = [];
  const review = await draft();
  failAudit = true;
  const failed = await POST(request({ operation: "confirm", token: review.token, confirmed: true }));
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).outcome, "unknown");
  assert.equal(cases.size, 0); assert.equal(events.length, 0);
  failAudit = false;
  const retry = await POST(request({ operation: "confirm", token: review.token, confirmed: true }));
  assert.equal(retry.status, 200); assert.equal(cases.size, 1); assert.equal(events.length, 1);
});

test("chat prepares a real review without calling a model or committing; unrelated conversation is untouched", async () => {
  resetRateLimits(); cases.clear();
  const response = await chat(new Request("http://localhost/api/agent/order", { method: "POST", headers: { "x-nowww-user-id": "owner" }, body: JSON.stringify({ message: "Open a support case: my order arrived with the wrong item." }) }));
  const result = await response.json();
  assert.equal(result.model, "authorized-support-draft");
  assert.equal(result.supportDraft.body, "my order arrived with the wrong item.");
  assert.equal(result.supportDraft.bookingId, undefined);
  assert.match(result.reply, /has not been sent/); assert.equal(cases.size, 0);
  assert.equal(supportRequest("Explain how support cases work"), null);
  assert.equal(supportRequest("Hi Noah"), null);
  assert.equal(supportRequest("Report a problem: parcel for order #own_order did not arrive")?.bookingId, "own_order");
  const anonymous = await chat(new Request("http://localhost/api/agent/order", { method: "POST", body: JSON.stringify({ message: "Report a problem: delivery is missing from the gate" }) }));
  assert.match((await anonymous.json()).reply, /Sign in/);
});

test("unsafe origins and oversized chunked JSON are refused without creating cases", async () => {
  resetRateLimits();
  assert.equal((await POST(request({ operation: "prepare", args }, "owner", { origin: "https://attacker.invalid" }))).status, 403);
  assert.equal((await POST(request({ operation: "prepare", args: { ...args, body: "x".repeat(70_000) } }))).status, 413);
  const actor = await resolveIdentity(new Request("http://localhost", { headers: { "x-nowww-user-id": "owner" } }));
  await assert.rejects(() => prepareSupportAction({ ...args, confirmed: true }, actor), /Unexpected argument/);
});
