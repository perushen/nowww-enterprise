import assert from "node:assert/strict";
import test from "node:test";

/**
 * Test-mode money is not owed to anybody.
 *
 * A Paystack test key, the demo provider and a quote taken in test mode all
 * produce bookings whose ledger entries look exactly like real ones. Without an
 * exclusion, a completed test order was reported as READY to pay a merchant and
 * a General in real money, and earned the customer real reward credit.
 *
 * Isolated: no database, no provider. Rows are stubbed in the shape the real
 * client returns them.
 */
Object.assign(process.env, { NODE_ENV: "test", NOWWW_REWARDS_ENABLED: "true", NOWWW_REWARD_CASHBACK_RATE: "0.05" });

type Row = Record<string, unknown>;

const live = { status: "COMPLETED", paymentProvider: "paystack", aiAgentLog: {}, paystackAttempt: { mode: "live" } };
const mainnet = {
  status: "COMPLETED", paymentProvider: "x402-mainnet",
  aiAgentLog: { testMode: true }, paystackAttempt: null,
  x402MainnetIntent: {
    status: "PAID", amountCents: 7500,
    fiatCoverage: { coveredCents: 7500, verifiedBy: "treasury-op",
      approvedBy: "finance-approver", approvedAt: new Date("2026-10-25T13:00:00Z"),
      revokedAt: null },
  },
};
const paystackTest = { status: "COMPLETED", paymentProvider: "paystack", aiAgentLog: {}, paystackAttempt: { mode: "test" } };
const demo = { status: "COMPLETED", paymentProvider: "demo", aiAgentLog: null, paystackAttempt: null };
const quotedInTest = { status: "COMPLETED", paymentProvider: "stripe", aiAgentLog: { testMode: true }, paystackAttempt: null };
// Older rows with nothing recorded about the mode: treated as live.
const unknown = { status: "COMPLETED", paymentProvider: null, aiAgentLog: null, paystackAttempt: null };

let ledger: Row[] = [];
let payouts: Row[] = [];
let bookings: Row[] = [];
let rewardWrites: Row[] = [];

Object.assign(globalThis, {
  prisma: {
    ledgerEntry: {
      findMany: async ({ where }: { where: Row }) =>
        structuredClone(ledger.filter((e) => e.account === where.account &&
          (!where.vendorId || e.vendorId === where.vendorId) && (!where.driverId || e.driverId === where.driverId))),
    },
    payout: { findMany: async ({ where }: { where: Row }) => structuredClone(payouts.filter(p => p.status === where.status && (!where.vendorId || p.vendorId === where.vendorId) && (!where.driverId || p.driverId === where.driverId))) },
    booking: {
      findUnique: async ({ where }: { where: Row }) => structuredClone(bookings.find((b) => b.id === where.id) ?? null),
      count: async () => 0,
      findMany: async () => [],
    },
    rewardEntry: {
      create: async ({ data }: { data: Row }) => { rewardWrites.push(data); return { id: `re${rewardWrites.length}`, ...data }; },
      findFirst: async () => null,
      findMany: async () => [],
    },
    referral: { findUnique: async () => null, findFirst: async () => null },
    bookingEvent: { create: async () => ({}) },
  },
});

const { owedToMerchant, owedToDriver, paidInTestMode } = await import("../lib/payouts");
const { earnOnCompletion } = await import("../lib/rewards/earn");

function entry(account: "MERCHANT" | "DRIVER", amountCents: number, booking: Row) {
  return { account, vendorId: account === "MERCHANT" ? "ven1" : null, driverId: account === "DRIVER" ? "drv1" : null, amountCents, currency: "zar", booking };
}

test("a test-mode order is not money the platform owes; a live one is", async () => {
  ledger = [
    entry("MERCHANT", -20_000, live), entry("DRIVER", -4_000, live),
    entry("MERCHANT", -20_000, paystackTest), entry("DRIVER", -4_000, paystackTest),
    entry("MERCHANT", -7_500, mainnet), entry("DRIVER", -1_100, mainnet),
  ];
  const merchant = await owedToMerchant("ven1");
  const driver = await owedToDriver("drv1");
  assert.equal(merchant.readyCents, 27_500, "live card plus real USDC are both payable");
  assert.equal(merchant.owedCents, 27_500);
  assert.equal(driver.readyCents, 5_100, "only real card and USDC are payable");
  assert.equal(driver.owedCents, 5_100);
});

test("demo settlements and test-mode quotes are excluded too; an unknown mode counts as live", async () => {
  ledger = [
    entry("MERCHANT", -10_000, demo),
    entry("MERCHANT", -10_000, quotedInTest),
    entry("MERCHANT", -7_000, unknown),
  ];
  assert.equal((await owedToMerchant("ven1")).readyCents, 7_000);
});

test("a live Paystack charge counts even if the quote said test mode", () => {
  // The provider's record of the charge describes what actually happened.
  assert.equal(paidInTestMode({ ...live, aiAgentLog: { testMode: true } }), false);
  assert.equal(paidInTestMode({ paymentProvider: "demo", paystackAttempt: { mode: "live" } }), true, "demo never moves money");
  assert.equal(paidInTestMode(mainnet), false, "verified Base USDC is real irrespective of old test-mode flags");
  assert.equal(paidInTestMode(null), false);
  assert.equal(paidInTestMode({}), false);
});

test("Base USDC merchants stay owed but unavailable without independently approved ZAR liquidity", async () => {
  payouts = [];
  const unfunded = { ...mainnet,
    x402MainnetIntent: { ...mainnet.x402MainnetIntent, fiatCoverage: null } };
  ledger = [entry("MERCHANT", -7_500, unfunded), entry("DRIVER", -1_100, unfunded)];
  let merchant = await owedToMerchant("ven1");
  let driver = await owedToDriver("drv1");
  assert.equal(merchant.owedCents, 7_500);
  assert.equal(merchant.unsettledCents, 7_500);
  assert.equal(merchant.readyCents, 0, "USDC is not yet spendable ZAR");
  assert.equal(driver.owedCents, 1_100);
  assert.equal(driver.readyCents, 0);

  const signedBySelf = { ...mainnet, x402MainnetIntent: {
    ...mainnet.x402MainnetIntent,
    fiatCoverage: { ...mainnet.x402MainnetIntent.fiatCoverage, approvedBy: "treasury-op" },
  }};
  ledger = [entry("MERCHANT", -7_500, signedBySelf)];
  assert.equal((await owedToMerchant("ven1")).readyCents, 0, "two distinct operators must sign");

  const revoked = { ...mainnet, x402MainnetIntent: {
    ...mainnet.x402MainnetIntent,
    fiatCoverage: { ...mainnet.x402MainnetIntent.fiatCoverage,
      revokedAt: new Date("2026-10-25T14:00:00Z") },
  }};
  ledger = [entry("MERCHANT", -7_500, revoked)];
  assert.equal((await owedToMerchant("ven1")).readyCents, 0, "revocation must hold later payouts");
  ledger = [entry("MERCHANT", -7_500, mainnet)];
  merchant = await owedToMerchant("ven1");
  assert.equal(merchant.readyCents, 7_500, "documented approval releases only funded money");
});

test("a cancelled test order is not held as unsettled either", async () => {
  ledger = [entry("MERCHANT", -20_000, { ...paystackTest, status: "CANCELLED" }), entry("MERCHANT", -5_000, live)];
  const merchant = await owedToMerchant("ven1");
  // `=== 0` rather than strictEqual: an empty sum negated is -0, which is zero.
  assert.ok(merchant.unsettledCents === 0, `unsettled ${merchant.unsettledCents}`);
  assert.equal(merchant.readyCents, 5_000);
});

test("Base USDC merchant liability respects completion, payout confirmation, pending transfers and cancellation", async () => {
  payouts = [];
  ledger = [entry("MERCHANT", -12_500, { ...mainnet, status: "PENDING" })];
  let balance = await owedToMerchant("ven1");
  assert.equal(balance.owedCents, 12_500);
  assert.equal(balance.unsettledCents, 12_500);
  assert.equal(balance.readyCents, 0, "no merchant disbursement before delivery");

  ledger = [entry("MERCHANT", -12_500, { ...mainnet, status: "COMPLETED" })];
  payouts = [
    { status: "RECORDED", vendorId: "ven1", amountCents: 3_000 },
    { status: "PENDING", vendorId: "ven1", amountCents: 2_000 },
  ];
  balance = await owedToMerchant("ven1");
  assert.equal(balance.owedCents, 9_500, "confirmed payout reduces liability");
  assert.equal(balance.inFlightCents, 2_000, "unconfirmed transfer is not yet paid");
  assert.equal(balance.readyCents, 7_500, "never offer the pending transfer twice");

  payouts = [];
  ledger = [
    entry("MERCHANT", -12_500, { ...mainnet, status: "CANCELLED" }),
    entry("MERCHANT", 12_500, { ...mainnet, status: "CANCELLED" }),
  ];
  balance = await owedToMerchant("ven1");
  assert.equal(balance.owedCents, 0, "confirmed refund reverses merchant liability");
  assert.equal(balance.readyCents, 0);
});

function order(id: string, mode: Row): Row {
  return {
    id, userId: "customer", status: "COMPLETED", paymentStatus: "PAID", type: "GROCERY",
    total: 250, totalCents: 25_000, vendorId: "ven1", vendor: { businessName: "Corner Store" },
    paymentProvider: mode.paymentProvider, aiAgentLog: mode.aiAgentLog, paystackAttempt: mode.paystackAttempt,
  };
}

test("a test-mode order earns no reward credit; a live one does", async () => {
  bookings = [order("test-order", paystackTest), order("demo-order", demo), order("live-order", live)];

  rewardWrites = [];
  const fromTest = await earnOnCompletion("test-order");
  assert.deepEqual(
    [fromTest.cashbackCents, fromTest.welcomeCents, fromTest.missionCents, fromTest.referralQualified],
    [0, 0, 0, false],
  );
  const fromDemo = await earnOnCompletion("demo-order");
  assert.equal(fromDemo.cashbackCents + fromDemo.welcomeCents + fromDemo.missionCents, 0);
  assert.equal(rewardWrites.length, 0, "nothing was granted for test money");

  // The control: the same order paid live does earn, so the exclusion is what
  // stopped the grants above rather than the stub.
  const fromLive = await earnOnCompletion("live-order");
  assert.ok(fromLive.cashbackCents > 0, "a live order earns cashback");
  assert.ok(rewardWrites.some((w) => w.kind === "ORDER_CASHBACK" && w.bookingId === "live-order"));
});
