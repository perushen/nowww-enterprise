import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_ALLOW_EXTERNAL_AI: "true", GOOGLE_CLOUD_PROJECT: "synthetic-noah-order-read" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
let modelCalls = 0, orderReads = 0;
Object.assign(globalThis, {
  vertexClient: { models: { generateContent: async () => { modelCalls++; throw new Error("Private order requests must not reach a model"); } } },
  prisma: {
    user: { findUnique: async ({ where }: { where: { id: string } }) => ["owner", "other"].includes(where.id) ? { id: where.id, role: "USER", name: "Synthetic user", email: "private@example.invalid", phone: "+27820000000", address: {} } : null },
    booking: { findUnique: async ({ where }: { where: { id: string } }) => { orderReads++; return where.id === "noah_original" ? { id: where.id, userId: "owner", status: "ASSIGNED", paymentStatus: "UNPAID", driverId: "private-driver", vendor: { businessName: "Private merchant detail" } } : null; } },
  },
});
const { POST } = await import("../app/api/agent/order/route");
const { resetRateLimits } = await import("../lib/rate-limit");
function request(actor?: string) { return new Request("http://localhost/api/agent/order", { method: "POST", headers: actor ? { "x-nowww-user-id": actor } : {}, body: JSON.stringify({ message: "Track order noah_original" }) }); }
test("actual chat API looks up the verified caller's order without a model or private fields", async () => {
  resetRateLimits();
  const response = await POST(request("owner"));
  const answer = await response.json();
  assert.equal(response.status, 200);
  assert.equal(answer.model, "authorized-order-read");
  assert.match(answer.reply, /order status assigned; payment status unpaid/);
  assert.match(answer.reply, /Checked .* SAST/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(JSON.stringify(answer), /private@example|27820000000|private-driver|Private merchant/);
  assert.equal(modelCalls, 0);
  assert.equal(orderReads, 1);
});
test("actual chat API hides another owner's order and asks anonymous callers to sign in", async () => {
  resetRateLimits();
  const other = await (await POST(request("other"))).json();
  assert.match(other.reply, /could not find that order in your account/);
  assert.doesNotMatch(other.reply, /assigned|unpaid|noah_original/);
  const before = orderReads;
  const anonymous = await (await POST(request())).json();
  assert.match(anonymous.reply, /Sign in/);
  assert.equal(orderReads, before);
  assert.equal(modelCalls, 0);
});
