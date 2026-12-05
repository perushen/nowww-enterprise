import assert from "node:assert/strict";
import test from "node:test";

process.env.CRON_SECRET = "diagnostic-test-secret";
process.env.WHATSAPP_ACCESS_TOKEN = "private-provider-token";
process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567";
const { GET } = await import("../app/api/cron/whatsapp/diagnostic/route");
const { whatsAppProviderDiagnostics } = await import("../lib/messaging/whatsapp-diagnostics");
const originalFetch = globalThis.fetch;

test("unauthenticated diagnostics cannot probe Meta or expose configuration", async () => {
  globalThis.fetch = async () => { assert.fail("provider must not be called"); };
  try {
    const response = await GET(new Request("https://nowww.example/api/cron/whatsapp/diagnostic"));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "Unauthorized" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  } finally { globalThis.fetch = originalFetch; }
});

test("operator diagnostics retain numeric Meta errors and discard echoed credentials and personal data", async () => {
  globalThis.fetch = async (_url, init) => {
    assert.equal(init?.method, undefined);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    return Response.json({ error: { code: 190, error_subcode: 463,
      message: "private-provider-token 27821234567 private-account@example.test", fbtrace_id: "private-trace" } }, { status: 400 });
  };
  try {
    const response = await GET(new Request("https://nowww.example/api/cron/whatsapp/diagnostic", {
      headers: { authorization: "Bearer diagnostic-test-secret" },
    }));
    const text = await response.text();
    assert.doesNotMatch(text, /private|27821234567|1234567|diagnostic-test-secret/);
    const result = JSON.parse(text);
    assert.equal(result.tokenCheck.code, 190);
    assert.equal(result.tokenCheck.subcode, 463);
    assert.equal(result.tokenCheck.reason, "token_rejected");
  } finally { globalThis.fetch = originalFetch; }
});

test("read access is reported without claiming a message was delivered", async () => {
  globalThis.fetch = async () => Response.json({ id: "private-account-id" });
  try {
    const result = await whatsAppProviderDiagnostics();
    assert.equal(result.configured, true);
    assert.equal(result.tokenCheck?.ok, true);
    assert.doesNotMatch(JSON.stringify(result), /private-account-id|delivered|sent/);
  } finally { globalThis.fetch = originalFetch; }
});

test("provider exceptions cannot leak credentials into the operator response", async () => {
  globalThis.fetch = async () => { throw new Error("private-provider-token"); };
  try {
    const result = await whatsAppProviderDiagnostics();
    assert.equal(result.tokenCheck?.reason, "provider_unreachable");
    assert.doesNotMatch(JSON.stringify(result), /private-provider-token/);
  } finally { globalThis.fetch = originalFetch; }
});
