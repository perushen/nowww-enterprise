// Install the existing Stripe client seam and a strict Paystack HTTP double.
// This is a process-local test fixture, not a runtime payment configuration.
// Unexpected networking is refused rather than forwarded to a real provider.
import assert from "node:assert/strict";
import { after } from "node:test";

type Row = Record<string, unknown>;
type Provider = {
  create: (body: Row) => Promise<unknown>;
  retrieve: (...args: string[]) => Promise<unknown>;
  expire: (...args: string[]) => Promise<unknown>;
  verify: (...args: string[]) => Promise<unknown>;
  initialize: (path: string, body: Row) => Promise<unknown>;
};
export function setSyntheticPaymentMode(mode: "test" | "live" | "unset") {
  if (process.env.NODE_ENV !== "test") throw new Error("Synthetic payment fixture requires NODE_ENV=test");
  process.env.PAYSTACK_LIVE_ENABLED = "true";
  process.env.NEXT_PUBLIC_APP_URL = "https://nowww.invalid";
  if (mode === "unset") {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.PAYSTACK_SECRET_KEY;
  } else {
    process.env.STRIPE_SECRET_KEY = `sk_${mode}_synthetic_only`;
    process.env.PAYSTACK_SECRET_KEY = `sk_${mode}_synthetic_only`;
  }
}
export function installSyntheticPaymentProvider(provider: Provider) {
  setSyntheticPaymentMode("test");
  Object.assign(globalThis, { stripe: { checkout: { sessions: provider } } });
  let unexpected = 0;
  const rejectUnexpected = (message: string): never => {
    unexpected++;
    throw new Error(message);
  };
  after(() => assert.equal(unexpected, 0, "Unanticipated outbound operation reached synthetic provider fixture"));
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://api.paystack.co") rejectUnexpected("Unexpected outbound request in synthetic payment test");
    const auth = new Headers(init?.headers).get("authorization");
    if (auth !== "Bearer " + process.env.PAYSTACK_SECRET_KEY || !auth?.endsWith("_synthetic_only")) {
      rejectUnexpected("Unexpected authorization in synthetic payment test");
    }
    let data;
    if (init?.method === "GET" && url.pathname.startsWith("/transaction/verify/")) {
      data = await provider.verify(decodeURIComponent(url.pathname.slice("/transaction/verify/".length)));
    } else if (init?.method === "POST" && url.pathname === "/transaction/initialize") {
      data = await provider.initialize(url.pathname, JSON.parse(String(init.body)));
    } else if (init?.method === "GET" && url.pathname.startsWith("/refund/")) {
      data = await provider.initialize(url.pathname, {});
    } else {
      rejectUnexpected("Unexpected Paystack operation in synthetic payment test");
    }
    return Response.json({ status: true, data });
  };
}
