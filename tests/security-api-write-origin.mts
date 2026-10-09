import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { apiWriteOriginAllowed } from "../lib/auth/api-write-origin";
import { middleware } from "../middleware";

// No live cookies, account, database or provider. The actual middleware receives
// synthetic HTTP requests and must reject before a protected handler can run.
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const origin = "https://nowww.co.za";
const req = (path = "/api/admin/approvals", headers: Record<string, string> = {}, method = "POST") =>
  new NextRequest(origin + path, { method, headers: { host: "nowww.co.za", ...headers },
    ...(method === "POST" ? { body: JSON.stringify({ actor: "DRIVER", id: "fixture", action: "suspend", note: "Synthetic origin test" }) } : {}) });

test("same-site cookie text/plain exploit is blocked before a privileged handler side effect", async () => {
  let mutations = 0;
  const request = req(undefined, { origin: "https://untrusted.nowww.co.za", "sec-fetch-site": "same-site", cookie: "fixture-session=synthetic", "content-type": "text/plain" });
  const response = await middleware(request);
  if (response.status !== 403) mutations++;
  assert.equal(response.status, 403); assert.equal(mutations, 0);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
test("missing/null/foreign origin with ambient cookies is denied even with arbitrary bearer", async () => {
  for (const hostileOrigin of [undefined, "null", "https://untrusted.nowww.co.za", "https://attacker.example"]) {
    const headers = { cookie: "fixture-session=synthetic", authorization: "Bearer attacker-token", ...(hostileOrigin ? { origin: hostileOrigin } : {}) };
    assert.equal(apiWriteOriginAllowed(req(undefined, headers)), false);
    assert.equal((await middleware(req(undefined, headers))).status, 403);
  }
});
test("the cookie fallback on recovery GET cannot be activated by a cross-site navigation", async () => {
  const request = req("/api/cron/recovery", { cookie: "fixture-session=synthetic", "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" }, "GET");
  assert.equal((await middleware(request)).status, 403);
  // Next can derive HEAD from GET. A same-site simple HEAD request must not
  // reach the side-effecting recovery implementation either.
  assert.equal((await middleware(req("/api/cron/recovery", { cookie: "fixture-session=synthetic", origin: "https://untrusted.nowww.co.za", "sec-fetch-site": "same-site" }, "HEAD"))).status, 403);
});
test("same-origin JSON and multipart writes retain ordinary authenticated browser behaviour", async () => {
  for (const contentType of ["application/json", "multipart/form-data; boundary=synthetic"]) {
    const request = req("/api/onboarding/documents", { origin, cookie: "fixture-session=synthetic", "sec-fetch-site": "same-origin", "content-type": contentType });
    assert.equal(apiWriteOriginAllowed(request), true);
    assert.equal((await middleware(request)).status, 200);
  }
});
test("originless cookie-free native bearer and cron service requests still reach their authentication guards", async () => {
  for (const [path, method] of [["/api/checkout", "POST"], ["/api/cron/recovery", "GET"], ["/api/cron/push", "GET"], ["/api/cron/whatsapp", "GET"]]) {
    const request = req(path, { authorization: "Bearer fixture-token", "content-type": "application/json" }, method);
    assert.equal(apiWriteOriginAllowed(request), true);
    assert.equal((await middleware(request)).status, 200);
  }
});
test("only exact signature-protected webhook paths bypass browser origin filtering", async () => {
  for (const name of ["paystack", "stripe", "whatsapp"]) {
    assert.equal(apiWriteOriginAllowed(req(`/api/webhooks/${name}`, { origin: "https://provider.example", "content-type": "application/json" })), true);
    assert.equal(apiWriteOriginAllowed(req(`/api/webhooks/${name}/untrusted`, { origin: "https://provider.example" })), false);
  }
  assert.equal(apiWriteOriginAllowed(req("/api/webhooks/unregistered", { origin: "https://provider.example" })), false);
  // Provider signatures are still checked by the actual handler, never this guard.
  process.env.PAYSTACK_SECRET_KEY = "sk_test_fixture_not_a_credential";
  const { POST } = await import("../app/api/webhooks/paystack/route");
  const response = await POST(req("/api/webhooks/paystack", { origin: "https://provider.example", "x-paystack-signature": "forged" }), undefined);
  assert.equal(response.status, 400);
  delete process.env.PAYSTACK_SECRET_KEY;
});
test("forwarded headers cannot substitute the trusted browser request origin", () => {
  assert.equal(apiWriteOriginAllowed(req(undefined, { origin: "https://attacker.example", "x-forwarded-host": "attacker.example", "x-forwarded-proto": "https" })), false);
  assert.equal(apiWriteOriginAllowed(req(undefined, { origin, "x-forwarded-host": "attacker.example" })), true);
});
test("safe reads and native CORS preflights remain unchanged", async () => {
  assert.equal((await middleware(req("/api/health", {}, "GET"))).status, 200);
  const preflight = await middleware(req("/api/checkout", { origin: "https://mobile.example" }, "OPTIONS"));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(preflight.headers.get("Access-Control-Allow-Headers"), "Content-Type, Authorization");
});
