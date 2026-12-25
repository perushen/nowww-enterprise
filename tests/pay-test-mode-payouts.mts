import assert from "node:assert/strict";
import test from "node:test";
import { syntheticLivePayment } from "./support/verified-live-payment";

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

const live = syntheticLivePayment("verified-live",25000);
const paystackTest = { status: "COMPLETED", paymentProvider: "paystack", aiAgentLog: {}, paystackAttempt: { mode: "test" } };
const demo = { status: "COMPLETED", paymentProvider: "demo", aiAgentLog: null, paystackAttempt: null };
const quotedInTest = { status: "COMPLETED", paymentProvider: "stripe", aiAgentLog: { testMode: true }, paystackAttempt: null };
// Older rows with nothing recorded about the mode remain held.
const unknown = { status: "COMPLETED", paymentProvider: null, aiAgentLog: null, paystackAttempt: null };

let ledger: Row[] = [];
let bookings: Row[] = [];
let rewardWrites: Row[] = [];

Object.assign(globalThis, {
  prisma: {
    $transaction:async(fn:(tx:unknown)=>Promise<unknown>)=>fn((globalThis as unknown as {prisma:unknown}).prisma),
    ledgerEntry: {
      findMany: async ({ where }: { where: Row }) =>
        structuredClone(ledger.filter((e) => e.account === where.account &&
          (!where.vendorId || e.vendorId === where.vendorId) && (!where.driverId || e.driverId === where.driverId))),
    },
    payout: { findMany: async () => [] },
    booking: {
      findUnique: async ({ where }: { where: Row }) => structuredClone(bookings.find((b) => b.id === where.id) ?? null),
      count: async () => 0,
      findMany: async ({where}:{where:Row}) => structuredClone(bookings.filter(b=>b.userId===where.userId&&b.status===where.status)),
    },
    rewardEntry: {
      createManyAndReturn:async({data}:{data:Row})=>{rewardWrites.push(data);return [{id:`re${rewardWrites.length}`,...data}];},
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
  ];
  const merchant = await owedToMerchant("ven1");
  const driver = await owedToDriver("drv1");
  assert.equal(merchant.readyCents, 20_000, "only the live order is ready to pay the merchant");
  assert.equal(merchant.owedCents, 20_000);
  assert.equal(driver.readyCents, 4_000, "only the live order is ready to pay the General");
  assert.equal(driver.owedCents, 4_000);
});

test("demo settlements and test-mode quotes are excluded too; an unknown allocation cannot become payable", async () => {
  ledger = [
    entry("MERCHANT", -10_000, demo),
    entry("MERCHANT", -10_000, quotedInTest),
    entry("MERCHANT", -7_000, unknown),
  ];
  const balance=await owedToMerchant("ven1");assert.equal(balance.readyCents,0);assert.equal(balance.reviewAllocationCents,7000);assert.equal(balance.sandboxAllocationCents,20000);assert.equal(balance.requiresReconciliation,true);
});

test("a test quote conflicting with live provider evidence cannot clear a payout", () => {
  assert.equal(paidInTestMode({ ...live, aiAgentLog: { testMode: true } }), true);
  assert.equal(paidInTestMode({ paymentProvider: "demo", paystackAttempt: { mode: "live" } }), true, "demo never moves money");
  assert.equal(paidInTestMode(null), false);
  assert.equal(paidInTestMode({}), false);
});

test("a cancelled test order is not held as unsettled either", async () => {
  ledger = [entry("MERCHANT", -20_000, { ...paystackTest, status: "CANCELLED" }), entry("MERCHANT", -5_000, live)];
  const merchant = await owedToMerchant("ven1");
  // `=== 0` rather than strictEqual: an empty sum negated is -0, which is zero.
  assert.ok(merchant.unsettledCents === 0, `unsettled ${merchant.unsettledCents}`);
  assert.equal(merchant.readyCents, 5_000);
});

function order(id:string,mode:Row):Row{
 const payment=mode===live?syntheticLivePayment(id,25000):{
   id,status:"COMPLETED",paymentStatus:"PAID",total:250,totalCents:25000,
   paymentProvider:mode.paymentProvider,aiAgentLog:mode.aiAgentLog,paystackAttempt:mode.paystackAttempt};
 return {...payment,userId:"customer",type:"GROCERY",vendorId:"ven1",vendor:{businessName:"Corner Store"},createdAt:new Date(),fulfillment:"delivery"};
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

test("historical provider marker alone is not verified money",async()=>{
 ledger=[entry("MERCHANT",-10000,{status:"COMPLETED",paymentProvider:"paystack",paystackAttempt:{mode:"live"}})];
 assert.equal((await owedToMerchant("ven1")).readyCents,0);
});

 test("pending refund freezes payout even on a matched live charge",async()=>{
  ledger=[entry("MERCHANT",-5000,{...live,aiAgentLog:{payment:{receiptMode:"live",provider:"stripe"},refund:{status:"pending"}}})];
  const held=await owedToMerchant("ven1");assert.equal(held.readyCents,0);assert.equal(held.reviewAllocationCents,5000);assert.equal(held.requiresReconciliation,true);
 });
