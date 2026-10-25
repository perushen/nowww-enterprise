import assert from "node:assert/strict";
import test from "node:test";
import { freezeNowwwTreasuryTerms, nowwwTreasuryObligation } from "../lib/x402-mainnet-treasury";

const receiver = "0x1111111111111111111111111111111111111111";
const now = new Date("2026-10-25T12:00:00Z");
const quote = {
  source: "approved independent source",
  observedAt: "2026-10-25T11:59:40Z",
  expiresAt: "2026-10-25T12:00:20Z",
  atomicNumerator: "5500", zarCentDenominator: "100",
  feedVerified: true,
};
test("NOWWW treasury terms preserve address, chain, native USDC, quoted amount", () => {
  const terms = freezeNowwwTreasuryTerms({ amountCents: 12501, receiver, verifiedTreasuryReceiver: receiver, quote, now });
  assert.equal(terms.payTo, receiver);
  assert.equal(terms.network, "eip155:8453");
  assert.equal(terms.amountAtomic, "687555");
});
test("receiver mismatch, stale or unverified quotes are blocked", () => {
  const original = { amountCents: 12501, receiver, verifiedTreasuryReceiver: receiver, quote, now };
  assert.throws(() => freezeNowwwTreasuryTerms({ ...original, verifiedTreasuryReceiver: "0x2222222222222222222222222222222222222222" }));
  assert.throws(() => freezeNowwwTreasuryTerms({ ...original, quote: { ...quote, feedVerified: false } }));
  assert.throws(() => freezeNowwwTreasuryTerms({ ...original, now: new Date("2026-10-25T12:00:21Z") }));
  assert.throws(() => freezeNowwwTreasuryTerms({ ...original, quote: { ...quote, zarCentDenominator: "0" } }));
});
test("merchant/driver balances cannot silently become payouts", () => {
  const v = nowwwTreasuryObligation({ receivedAtomic: 123n, settled: true, merchantDueCents: 800, driverDueCents: 100, platformDueCents: 100, orderTotalCents: 1000 });
  assert.equal(v.payoutsAuthorized, false);
  assert.equal(v.merchantLiabilityCents, 800);
  assert.throws(() => nowwwTreasuryObligation({ receivedAtomic: 123n, settled: false, merchantDueCents: 800, driverDueCents: 100, platformDueCents: 100, orderTotalCents: 1000 }));
  assert.throws(() => nowwwTreasuryObligation({ receivedAtomic: 123n, settled: true, merchantDueCents: 800, driverDueCents: 100, platformDueCents: 101, orderTotalCents: 1000 }));
});
