import assert from "node:assert/strict";
import test from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { X402_ASSET, X402_NETWORK, readX402Config, x402AtomicAmount, x402EnvironmentAllowed } from "../lib/x402-config";
import { canonicalX402, decodeX402Header, preparePaymentRequired, readX402Terms, settleX402Payment, validatePaymentPayload, validateX402Settlement, verifyX402Payment, x402Digest, X402UnknownSettlement } from "../lib/x402-protocol";

// Synthetic rational conversion only; this is not a live FX quote or wallet.
const now = new Date("2026-10-25T08:00:00.000Z");
const env = { NODE_ENV: "test", NEXT_PUBLIC_APP_URL: "http://localhost:3000", NOWWW_X402_ENVIRONMENT: "test", NOWWW_X402_ENABLED: "true", NOWWW_X402_PAY_TO: "0x1111111111111111111111111111111111111111", NOWWW_X402_RATE_ATOMIC_NUMERATOR: "7", NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR: "3", NOWWW_X402_RATE_SOURCE: "synthetic unit fixture", NOWWW_X402_RATE_OBSERVED_AT: "2026-10-25T07:59:00.000Z", NOWWW_X402_RATE_EXPIRES_AT: "2026-10-25T08:20:00.000Z" };
const readiness = readX402Config(env, now);
assert.ok(readiness.available);
const config = readiness.config;
const terms = preparePaymentRequired({ resourceUrl: "http://localhost:3000/api/checkout/x402?bookingId=fixture", amountCents: 10000, nonce: `0x${"ab".repeat(32)}`, expiresAt: new Date(now.getTime() + 120_000) }, config, now);
const account = privateKeyToAccount(generatePrivateKey());
const types = { TransferWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] } as const;
async function signed(overrides: Record<string, unknown> = {}) {
  const authorization = { from: account.address, to: config.payTo, value: terms.atomicAmount, validAfter: "0", validBefore: String(Date.parse(terms.expiresAt) / 1000), nonce: terms.nonce };
  const signature = await account.signTypedData({ domain: { name: "USDC", version: "2", chainId: 84532, verifyingContract: X402_ASSET }, types, primaryType: "TransferWithAuthorization", message: { from: authorization.from, to: authorization.to as `0x${string}`, value: BigInt(authorization.value), validAfter: BigInt(0), validBefore: BigInt(authorization.validBefore), nonce: authorization.nonce as `0x${string}` } });
  return { x402Version: 2, resource: terms.required.resource, accepted: terms.requirements, payload: { signature, authorization }, ...overrides };
}

test("x402 is disabled by default and test environment/recipient/rate are explicit", () => {
  assert.equal(readX402Config({}, now).available, false);
  for (const key of ["NOWWW_X402_ENVIRONMENT", "NOWWW_X402_ENABLED", "NOWWW_X402_PAY_TO", "NOWWW_X402_RATE_ATOMIC_NUMERATOR", "NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR", "NOWWW_X402_RATE_SOURCE", "NOWWW_X402_RATE_OBSERVED_AT", "NOWWW_X402_RATE_EXPIRES_AT"]) assert.equal(readX402Config({ ...env, [key]: "" }, now).available, false, key);
  assert.equal(readX402Config({ ...env, NOWWW_X402_PAY_TO: `0x${"0".repeat(40)}` }, now).available, false);
});
test("production, canonical public domain and ambiguous deployments remain closed", () => {
  for (const patch of [{ VERCEL_ENV: "production" }, { NEXT_PUBLIC_APP_URL: "https://nowww.co.za" }, { NEXT_PUBLIC_APP_URL: "https://www.nowww.co.za", VERCEL_ENV: "preview" }, { NEXT_PUBLIC_APP_URL: "https://unknown.example" }, { NEXT_PUBLIC_APP_URL: "http://localhost:3000/path" }, { NEXT_PUBLIC_APP_URL: "http://user:pass@localhost:3000" }]) assert.equal(x402EnvironmentAllowed({ ...env, ...patch }), false);
  assert.equal(x402EnvironmentAllowed({ ...env, NODE_ENV: "production" }), true, "isolated built loopback is allowed");
  assert.equal(x402EnvironmentAllowed({ ...env, VERCEL_ENV: "preview", NEXT_PUBLIC_APP_URL: "https://fixture.vercel.app" }), true);
});
test("conversion snapshot rejects zero/floating/stale/future/overlong rates", () => {
  for (const patch of [{ NOWWW_X402_RATE_ATOMIC_NUMERATOR: "0" }, { NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR: "1.5" }, { NOWWW_X402_RATE_EXPIRES_AT: now.toISOString() }, { NOWWW_X402_RATE_OBSERVED_AT: "2026-10-25T08:01:00Z" }, { NOWWW_X402_RATE_EXPIRES_AT: "2026-10-26T08:01:00Z" }]) assert.equal(readX402Config({ ...env, ...patch }, now).available, false);
});
test("integer rational conversion rounds only atomic units, preserves large exact values", () => {
  assert.equal(x402AtomicAmount(10000, config.rate), "23334");
  assert.equal(x402AtomicAmount(Number.MAX_SAFE_INTEGER, { ...config.rate, atomicNumerator: "100000000000000000000000000000", zarMinorDenominator: "1" }), "900719925474099100000000000000000000000000000");
  for (const amount of [0, 99, 100.1, NaN, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => x402AtomicAmount(amount, config.rate));
});
test("protocol challenge is v2 exact test USDC upfront with bounded expiry and no invented recipient", () => {
  assert.equal(terms.required.x402Version, 2); assert.equal(terms.requirements.scheme, "exact");
  assert.equal(terms.requirements.network, X402_NETWORK); assert.equal(terms.requirements.asset, X402_ASSET);
  assert.equal(terms.requirements.payTo, env.NOWWW_X402_PAY_TO); assert.equal(terms.requirements.extra?.paymentFlow, "upfront");
  assert.equal(terms.expiresAt, "2026-10-25T08:02:00.000Z"); assert.deepEqual(readX402Terms(terms), terms);
  assert.throws(() => preparePaymentRequired({ resourceUrl: "https://attacker.example/api/checkout/x402?bookingId=fixture", amountCents: 10000, nonce: terms.nonce, expiresAt: new Date(now.getTime() + 120_000) }, config, now));
});
test("actual ephemeral EIP-712 signature validates independently of facilitator fixtures", async () => {
  const payload = await signed();
  const checked = await validatePaymentPayload(payload, terms, now);
  assert.equal(checked.payer, account.address.toLowerCase()); assert.equal(checked.nonce, terms.nonce);
  assert.match(checked.proofDigest, /^[0-9a-f]{64}$/);
  assert.equal((await validatePaymentPayload(decodeX402Header(Buffer.from(JSON.stringify(payload)).toString("base64")), terms, now)).proofDigest, checked.proofDigest);
});
test("wrong EIP-712 signer/domain cannot authorize the review", async () => {
  const payload = await signed();
  const other = privateKeyToAccount(generatePrivateKey());
  payload.payload.authorization.from = other.address;
  await assert.rejects(validatePaymentPayload(payload, terms, now), /does not match/);
});
test("tampered resource, network, amount, asset, recipient, scheme and domain are refused", async () => {
  for (const patch of [{ amount: "23333" }, { network: "eip155:8453" }, { asset: "0x2222222222222222222222222222222222222222" }, { payTo: "0x2222222222222222222222222222222222222222" }, { scheme: "upto" }, { extra: { ...terms.requirements.extra, name: "Other" } }, { extra: { ...terms.requirements.extra, version: "1" } }]) {
    const payload = await signed({ accepted: { ...terms.requirements, ...patch } });
    await assert.rejects(validatePaymentPayload(payload, terms, now));
  }
  await assert.rejects(validatePaymentPayload(await signed({ resource: { ...terms.required.resource, url: "http://localhost:3000/api/checkout/x402?bookingId=other" } }), terms, now));
});
test("nonce, sender amount and time window are exact reviewed values", async () => {
  for (const patch of [{ nonce: `0x${"cd".repeat(32)}` }, { value: "1" }, { validAfter: "1" }, { validBefore: String(Date.parse(terms.expiresAt) / 1000 + 1) }]) {
    const payload = await signed(); Object.assign(payload.payload.authorization, patch);
    await assert.rejects(validatePaymentPayload(payload, terms, now));
  }
  await assert.rejects(validatePaymentPayload(await signed(), terms, new Date(terms.expiresAt)));
});
test("malformed and oversized proof headers are refused before a provider call", () => {
  for (const header of ["", "not-base64!", "a".repeat(12001), Buffer.from("not JSON").toString("base64")]) assert.throws(() => decodeX402Header(header));
});
test("canonical proof/terms fingerprints ignore object key order", () => {
  assert.equal(canonicalX402({ b: 2, a: { d: 4, c: 3 } }), canonicalX402({ a: { c: 3, d: 4 }, b: 2 }));
  assert.equal(x402Digest(terms), x402Digest(JSON.parse(JSON.stringify(terms))));
});
test("verify is not settlement and official client receives the frozen requirements", async () => {
  const old = globalThis.fetch; let calls = 0;
  try {
    const checked = await validatePaymentPayload(await signed(), terms, now);
    globalThis.fetch = async (input, options) => {
      calls++; assert.equal(String(input), "https://x402.org/facilitator/verify");
      const body = JSON.parse(String(options?.body)); assert.equal(body.x402Version, 2); assert.deepEqual(body.paymentRequirements, terms.requirements);
      return Response.json({ isValid: true, payer: checked.payer });
    };
    assert.equal(await verifyX402Payment(checked, terms, config), true); assert.equal(calls, 1);
  } finally { globalThis.fetch = old; }
});
test("successful settlement requires exact network/payer/hash and any returned amount", async () => {
  const checked = await validatePaymentPayload(await signed(), terms, now);
  const receipt = { success: true, transaction: `0x${"12".repeat(32)}`, network: X402_NETWORK, payer: checked.payer, amount: terms.atomicAmount };
  assert.deepEqual(validateX402Settlement(receipt, checked, terms), receipt);
  for (const patch of [{ success: false }, { transaction: "" }, { network: "eip155:8453" as typeof X402_NETWORK }, { payer: env.NOWWW_X402_PAY_TO }, { amount: "1" }]) assert.throws(() => validateX402Settlement({ ...receipt, ...patch }, checked, terms));
});
test("official settle client does not blindly retry an uncertain network outcome", async () => {
  const old = globalThis.fetch; let calls = 0;
  try {
    const checked = await validatePaymentPayload(await signed(), terms, now);
    globalThis.fetch = async input => { calls++; assert.equal(String(input), "https://x402.org/facilitator/settle"); throw new Error("Controlled transport response loss"); };
    await assert.rejects(settleX402Payment(checked, terms, config)); assert.equal(calls, 1);
  } finally { globalThis.fetch = old; }
});
test("official settlement_pending preserves only the validated broadcast reference and never implies paid", async () => {
  const old = globalThis.fetch; let calls = 0;
  try {
    const checked = await validatePaymentPayload(await signed(), terms, now);
    for (const status of [200, 503]) {
      const transaction = `0x${"45".repeat(32)}`;
      globalThis.fetch = async () => { calls++; return Response.json({ success: false, errorReason: "settlement_pending", network: X402_NETWORK, transaction, payer: checked.payer, errorMessage: "untrusted provider diagnostic is not retained" }, { status }); };
      await assert.rejects(settleX402Payment(checked, terms, config), error => {
        assert.ok(error instanceof X402UnknownSettlement);
        assert.deepEqual(error.evidence, { success: false, errorReason: "settlement_pending", transaction, network: X402_NETWORK, payer: checked.payer });
        return true;
      });
    }
    assert.equal(calls, 2);
  } finally { globalThis.fetch = old; }
});
