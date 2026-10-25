import assert from "node:assert/strict";
import test from "node:test";
import {
  facilitatorSettings, assertSupportedProductionRail, verifyProductionAuthorization,
  settleProductionAuthorization, FacilitatorUncertain,
} from "../lib/x402-mainnet-facilitator";

const config = facilitatorSettings({
  NOWWW_X402_MAINNET_FACILITATOR_URL: "https://facilitator.example.com",
  NOWWW_X402_MAINNET_FACILITATOR_HOST: "facilitator.example.com",
  NOWWW_X402_MAINNET_FACILITATOR_TOKEN: "test-placeholder",
});
const requirements = {
  scheme: "exact" as const,
  network: "eip155:8453" as const,
  amount: "1000000",
  asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  payTo: "0x1111111111111111111111111111111111111111",
  maxTimeoutSeconds: 45,
  extra: { name: "USD Coin", version: "2", assetTransferMethod: "eip3009", paymentFlow: "upfront" },
};
const payment = { payload: {
  x402Version: 2,
  resource: { url: "https://example.com/api/checkout/x402/mainnet" },
  accepted: requirements,
  payload: { authorization: {}, signature: "" },
}, requirements } as Parameters<typeof verifyProductionAuthorization>[1];
function fake(data: unknown, onRequest?: (url: string, init?: RequestInit) => void) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    onRequest?.(String(url), init);
    return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}
test("facilitator URL and host must match trusted configuration", () => {
  assert.throws(() => facilitatorSettings({ NOWWW_X402_MAINNET_FACILITATOR_URL: "http://127.0.0.1:8000", NOWWW_X402_MAINNET_FACILITATOR_HOST: "127.0.0.1" }));
  assert.throws(() => facilitatorSettings({ NOWWW_X402_MAINNET_FACILITATOR_URL: "https://evil.example", NOWWW_X402_MAINNET_FACILITATOR_HOST: "facilitator.example.com" }));
});
test("supported rails must advertise exact Base mainnet v2", async () => {
  await assertSupportedProductionRail(config, fake({ kinds: [{ x402Version: 2, scheme: "exact", network: "eip155:8453" }] }));
  await assert.rejects(assertSupportedProductionRail(config, fake({ kinds: [{ x402Version: 1, scheme: "exact", network: "eip155:8453" }] })));
});
test("facilitator verification authenticates and binds payer", async () => {
  let called = false;
  await verifyProductionAuthorization(config, payment, "0x2222222222222222222222222222222222222222", fake({ isValid: true, payer: "0x2222222222222222222222222222222222222222" }, (url, init) => {
    assert.ok(url.endsWith("/verify"));
    assert.equal((init?.headers as Record<string, string>).authorization, "Bearer test-placeholder");
    called = true;
  }));
  assert.equal(called, true);
  await assert.rejects(verifyProductionAuthorization(config, payment, "0x2222222222222222222222222222222222222222", fake({ isValid: true, payer: "0x3333333333333333333333333333333333333333" })));
});
test("settlement errors become UNKNOWN and never retry", async () => {
  let called = 0;
  await assert.rejects(settleProductionAuthorization(config, payment, "0x2222222222222222222222222222222222222222", (async () => { called++; throw new Error("timeout"); }) as typeof fetch), FacilitatorUncertain);
  assert.equal(called, 1);
  const r = await settleProductionAuthorization(config, payment, "0x2222222222222222222222222222222222222222", fake({
    success: true, network: "eip155:8453", transaction: "0x" + "aa".repeat(32), payer: "0x2222222222222222222222222222222222222222",
  }));
  assert.equal(r.amount, "1000000");
});
