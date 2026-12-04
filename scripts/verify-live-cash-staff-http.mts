import assert from "node:assert/strict";
import test from "node:test";
import type { AppRole, Identity } from "@/lib/auth/identity";
import { LiveCashError } from "@/lib/cash-live/policy";
import { cashStaffHandler } from "@/lib/cash-live/staff-http";

const collectBody = { bookingId: "order_fixture", amountCents: 5065, pin: "012345", confirmed: true };
const remitBody = { bookingId: "order_fixture", amountCents: 5065, receiptRef: "fixture_receipt", confirmed: true };

function fixture(role: AppRole = "DRIVER", overrides: Partial<Identity> = {}) {
  const seen: unknown[] = [];
  const actor: Identity = {
    userId: "test_actor", email: "", phone: "", name: "",
    role, mode: "supabase", supabaseId: "test_subject", ...overrides,
  };
  const deps = {
    requireTerms: () => undefined as unknown,
    identify: async () => (seen.push("identify"), actor as Identity | null),
    limit: async (key: string) => (seen.push(key), { shared: true, allowed: true, retryAfterSeconds: 0 }),
    service: {
      collect: async (...args: Parameters<Parameters<typeof cashStaffHandler>[1]["service"]["collect"]>) => {
        seen.push(["collect", ...args]);
        return { ok: true, reused: false, receipt: { bookingId: "order_fixture", amountCents: 5065, custody: "WITH_GENERAL", reviewId: "internal_review" } } as Awaited<ReturnType<Parameters<typeof cashStaffHandler>[1]["service"]["collect"]>>;
      },
      remit: async (...args: Parameters<Parameters<typeof cashStaffHandler>[1]["service"]["remit"]>) => {
        seen.push(["remit", ...args]);
        return { reused: false, amountCents: 5065, custody: "REMITTED" } as const;
      },
    },
  };
  return { seen, actor, deps };
}

function call(f: ReturnType<typeof fixture>, action: "collect" | "remit", body: unknown, headers?: Record<string, string>) {
  const req = new Request(`http://127.0.0.1/api/${action === "collect" ? "drivers/jobs/cash-collect" : "admin/operations/cash-remit"}`, {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers },
  });
  return cashStaffHandler(action, f.deps)(req);
}

test("absent switch and invalid accepted terms hide routes before identity or writes", async () => {
  for (const code of ["DISABLED", "TERMS"]) {
    for (const action of ["collect", "remit"] as const) {
      const f = fixture();
      f.deps.requireTerms = () => { throw new LiveCashError(code, "private configuration"); };
      const resp = await call(f, action, {});
      assert.equal(resp.status, 404);
      assert.equal(resp.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(f.seen, []);
      assert.doesNotMatch(await resp.text(), /configuration/);
    }
  }
});
test("exact roles only, including no admin-to-General override", async () => {
  for (const [role, action, body] of [
    ["ADMIN", "collect", collectBody], ["DRIVER", "remit", remitBody],
    ["USER", "collect", collectBody], ["VENDOR", "remit", remitBody],
  ] as const) {
    const f = fixture(role);
    assert.equal((await call(f, action, body)).status, 403);
    assert.deepEqual(f.seen, ["identify"]);
  }
  const anonymous = fixture();
  anonymous.deps.identify = async () => null;
  assert.equal((await call(anonymous, "collect", collectBody)).status, 401);
  for (const identity of [{ mode: "demo" }, { mode: "whatsapp" }, { supabaseId: null }] as const) {
    const f = fixture("DRIVER", identity);
    assert.equal((await call(f, "collect", collectBody)).status, 401);
  }
});
test("cross-site and non-JSON browser mutations denied before identity", async () => {
  const f = fixture();
  assert.equal((await call(f, "collect", collectBody, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await call(f, "collect", collectBody, { "Content-Type": "text/plain" })).status, 415);
  assert.deepEqual(f.seen, []);
});
test("requires exact structured input; no amount coercion, PIN normalization or extra fields", async () => {
  const f = fixture();
  for (const body of [null, [], { ...collectBody, confirmed: false }, { ...collectBody, confirmed: "true" },
    { ...collectBody, amountCents: "5065" }, { ...collectBody, amountCents: 50.65 },
    { ...collectBody, amountCents: 100_001 }, { ...collectBody, pin: " 012345" }, { ...collectBody, pin: 12345 },
    { ...collectBody, location: "private_test_value" }, JSON.parse('{"__proto__":{}}')]) {
    const r = await call(f, "collect", body);
    assert.equal(r.status, 400);
    assert.doesNotMatch(await r.text(), /private_test_value|012345|__proto__/);
  }
  assert.ok(f.seen.every(v => v === "identify"));
  const admin = fixture("ADMIN");
  assert.equal((await call(admin, "remit", { ...remitBody, receiptRef: "https://invalid.test/" })).status, 400);
  assert.deepEqual(admin.seen, ["identify"]);
});
test("shared counter must be present and honors Retry-After", async () => {
  const f = fixture();
  f.deps.limit = async () => ({ shared: false, allowed: true, retryAfterSeconds: 0 });
  assert.equal((await call(f, "collect", collectBody)).status, 503);
  f.deps.limit = async () => ({ shared: true, allowed: false, retryAfterSeconds: 23 });
  const refused = await call(f, "collect", collectBody);
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get("retry-after"), "23");
  assert.deepEqual(f.seen, ["identify", "identify"]);
});
test("General receipt exposes only amount, booking and custody; keeps leading zero PIN", async () => {
  const f = fixture();
  const response = await call(f, "collect", collectBody);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true, reused: false, receipt: { bookingId: "order_fixture", amountCents: 5065, custody: "WITH_GENERAL" },
  });
  assert.deepEqual(f.seen, ["identify", "live-cash:collect:test_actor",
    ["collect", f.actor, "order_fixture", { amountCents: 5065, pin: "012345", confirmed: true }]]);
});
test("Ops remittance uses exact input and does not echo custody reference", async () => {
  const f = fixture("ADMIN");
  const response = await call(f, "remit", remitBody);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, reused: false, amountCents: 5065, custody: "REMITTED" });
  assert.deepEqual(f.seen, ["identify", "live-cash:remit:test_actor",
    ["remit", f.actor, "order_fixture", { amountCents: 5065, receiptRef: "fixture_receipt", confirmed: true }]]);
});
test("wrong PIN and unknown DB failure have distinct safe outcomes without private values", async () => {
  const f = fixture();
  f.deps.service.collect = async () => ({ ok: false });
  const wrong = await call(f, "collect", collectBody);
  assert.equal(wrong.status, 409);
  assert.equal((await wrong.json()).code, "PIN");
  f.deps.service.collect = async () => { throw new LiveCashError("ROLE", "internal_booking_124"); };
  const unassigned = await call(f, "collect", collectBody);
  assert.equal(unassigned.status, 404);
  assert.doesNotMatch(await unassigned.text(), /internal_booking/);
  f.deps.service.collect = async () => { throw new LiveCashError("REVIEW_CHANGED", "internal_booking_124"); };
  const stale = await call(f, "collect", collectBody);
  assert.equal(stale.status, 404);
  f.deps.service.collect = async () => { throw new Error("postgres connection details"); };
  const down = await call(f, "collect", collectBody);
  assert.equal(down.status, 503);
  assert.doesNotMatch(await down.text(), /postgres/);
});
