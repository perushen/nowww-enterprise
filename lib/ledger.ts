import { knownTestPayment } from "@/lib/test-payment";
import { prisma } from "@/lib/prisma";
import type { LedgerAccount, LedgerEntryType, Prisma } from "@prisma/client";
import { logError } from "@/lib/observability";

/**
 * Auditable money movements for a booking.
 *
 * Every entry is signed minor units from the platform's point of view: positive
 * is money received, negative is money owed or paid out. A settled booking's
 * entries sum to zero, so an imbalance is a detectable fault rather than an
 * invisible one.
 *
 * Amounts come from the immutable OrderLine snapshot and the booking's
 * totalCents, never from the mutable Product table or from booking JSON.
 */

/**
 * The driver's share of the transport fee.
 *
 * This is a commercial decision that has not been approved. It stays
 * configuration rather than a hard-coded policy, and the rate actually used is
 * written onto the entry so history stays readable after the rate changes.
 */
export function driverKeepRate() {
  const raw = Number(process.env.NOWWW_DRIVER_KEEP_RATE ?? 0.8);
  if (!Number.isFinite(raw) || raw < 0 || raw > 1) return 0.8;
  return raw;
}

 type BookingMoney = {
  bookingId: string;
  currency: string;
  /** What the order is worth. Unchanged by any credit applied to it. */
  totalCents: number;
  /** The part reward credit covered, which the platform funded. */
  creditCents: number;
  /** The part the customer actually paid a provider. */
  chargedCents: number;
  merchandiseCents: number;
  transportCents: number;
  vendorId: string | null;
};

type EntryInput = {
  entryType: LedgerEntryType;
  account: LedgerAccount;
  amountCents: number;
  reference: string;
  vendorId?: string | null;
  driverId?: string | null;
  detail?: string;
};

/** Split a booking into the amounts the ledger needs. */
export async function resolveBookingMoney(bookingId: string, db: Pick<Prisma.TransactionClient,"booking">=prisma, strict=false): Promise<BookingMoney | null> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, total: true, totalCents: true, currency: true, vendorId: true,
      creditAppliedCents: true,paymentStatus:true,aiAgentLog:true,stripeSessionId:true,
      orderLines: { select: { lineTotalCents: true } },
    },
  });
  if (!booking||knownTestPayment(booking)) return null;

  // totalCents is authoritative; the float is only a fallback for rows written
  // before it existed.
  const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
  const merchandiseCents = booking.orderLines.reduce((sum, line) => sum + line.lineTotalCents, 0);
  if(strict&&(!Number.isSafeInteger(booking.totalCents)||booking.totalCents!==totalCents||totalCents<=0||
    booking.total!==totalCents/100||booking.currency!=="zar"||!Number.isSafeInteger(booking.creditAppliedCents)||
    booking.creditAppliedCents<=0||booking.creditAppliedCents>=totalCents||
    !Number.isSafeInteger(merchandiseCents)||merchandiseCents<0||merchandiseCents>totalCents||
    booking.orderLines.some(line=>!Number.isSafeInteger(line.lineTotalCents)||line.lineTotalCents<=0)))return null;
  // Clamped to the order: a credit larger than the order would be a data fault,
  // and the ledger must not silently absorb one.
  const creditCents = Math.max(0, Math.min(booking.creditAppliedCents ?? 0, totalCents));
  return {
    bookingId: booking.id,
    currency: booking.currency,
    totalCents,
    creditCents,
    chargedCents: totalCents - creditCents,
    // Whatever is not goods is transport. Clamped so bad data cannot invent a
    // negative fee; reconciliation reports the imbalance instead.
    merchandiseCents: Math.min(merchandiseCents, totalCents),
    transportCents: Math.max(0, totalCents - merchandiseCents),
    vendorId: booking.vendorId,
  };
}

export function driverShareCents(transportCents: number, rate = driverKeepRate()) {
  const share = Math.round(transportCents * rate);
  return Math.max(0, Math.min(transportCents, share));
}

/**
 * What a General earns from a job, by the same split the ledger posts: their
 * share of the transport, which is whatever of the total is not goods. The
 * driver page showed 80% of the whole basket, so a R500 order with a R40
 * delivery read "R400 est. net" and paid R32.
 */
export function driverEarnCents(booking: { total: number; totalCents?: number | null; orderLines?: Array<{ lineTotalCents: number }> }) {
  const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
  const goods = (booking.orderLines ?? []).reduce((sum, line) => sum + line.lineTotalCents, 0);
  return driverShareCents(Math.max(0, totalCents - Math.min(goods, totalCents)));
}

/** A booking for a General's screen: what they earn, without the basket's own prices. */
export function withDriverEarnings<T extends { total: number; totalCents?: number | null; orderLines?: Array<{ lineTotalCents: number }> }>(booking: T) {
  const { orderLines, ...rest } = booking;
  return { ...rest, earnCents: driverEarnCents({ ...booking, orderLines }) };
}

/** Write entries, ignoring any that were already posted. */
async function post(bookingId: string, currency: string, entries: EntryInput[],db:Pick<Prisma.TransactionClient,"ledgerEntry">=prisma,strict=false) {
  const usable = entries.filter((e) => e.amountCents !== 0);
  if (!usable.length) return 0;
  const result = await db.ledgerEntry.createMany({
    data: usable.map((e) => ({
      bookingId,
      currency,
      entryType: e.entryType,
      account: e.account,
      amountCents: e.amountCents,
      reference: e.reference,
      vendorId: e.vendorId ?? null,
      driverId: e.driverId ?? null,
      detail: e.detail ?? null,
    })),
    skipDuplicates: !strict,
  });
  return result.count;
}

/**
 * Money arrived. The customer's payment is recorded, the merchant's goods value
 * becomes payable, and the transport fee is held by the platform until the trip
 * is actually completed.
 *
 * Where reward credit covered part of the order, the customer's entry is what they
 * actually paid and a separate entry records the part the platform funded. The two
 * together still equal the order, so the booking sums to zero and the merchant is
 * owed the full goods value either way — a discount the platform chose to give is
 * not a discount the merchant agreed to.
 */
export async function postSettlement(bookingId: string) {
  const money = await resolveBookingMoney(bookingId);
  if (!money || money.totalCents <= 0) return 0;

  return post(money.bookingId, money.currency, settlementEntries(money));
}

function settlementEntries(money:BookingMoney):EntryInput[]{
 return [
    {
      entryType: "CHARGE",
      account: "CUSTOMER",
      amountCents: money.chargedCents,
      reference: `${money.bookingId}:charge`,
      detail: money.creditCents > 0 ? "Customer payment received, net of reward credit" : "Customer payment received",
    },
    {
      entryType: "REWARD_CREDIT",
      account: "PLATFORM",
      amountCents: money.creditCents,
      reference: `${money.bookingId}:reward-credit`,
      detail: "Reward credit funded by the platform",
    },
    {
      entryType: "MERCHANDISE",
      account: "MERCHANT",
      amountCents: -money.merchandiseCents,
      reference: `${money.bookingId}:merchandise`,
      vendorId: money.vendorId,
      detail: "Goods value payable to the merchant",
    },
    {
      entryType: "TRANSPORT",
      account: "PLATFORM",
      amountCents: -money.transportCents,
      reference: `${money.bookingId}:transport-hold`,
      detail: "Transport fee held until the trip completes",
    },
  ];
}

type SettlementDb=Pick<Prisma.TransactionClient,"booking"|"ledgerEntry"|"bookingEvent">;
const settlementRefs=(id:string)=>["charge","reward-credit","merchandise","transport-hold"].map(s=>`${id}:${s}`);

/** Exact ledger and audit readback for the newly atomic credited lane.
 * Never repair missing historical movements from a PAID flag. */
export async function matchesAtomicSettlementLedger(db:SettlementDb,id:string,receipt:{provider:string;reference:string;paymentIntentId:string|null;amountCents:number}){
 const money=await resolveBookingMoney(id,db,true);
 if(!money||money.chargedCents!==receipt.amountCents)return false;
 const expected=settlementEntries(money).filter(e=>e.amountCents!==0);
 const entries=await db.ledgerEntry.findMany({where:{OR:[{reference:{in:settlementRefs(id)}},{bookingId:id,entryType:{in:["CHARGE","REWARD_CREDIT","MERCHANDISE"]}}]},take:expected.length+1});
 if(entries.length!==expected.length||entries.reduce((sum,e)=>sum+e.amountCents,0)!==0||
   !expected.every(e=>entries.some(a=>a.bookingId===id&&a.reference===e.reference&&a.entryType===e.entryType&&a.account===e.account&&
     a.amountCents===e.amountCents&&a.currency===money.currency&&a.vendorId===(e.vendorId??null)&&a.driverId===(e.driverId??null))))return false;
 const events=await db.bookingEvent.findMany({where:{bookingId:id,event:"PAYMENT_CONFIRMED"},take:2});
 if(events.length!==1)return false;
 const e=events[0],m=e.metadata as Record<string,unknown>|null;
 return e.actorType==="PROVIDER"&&e.actorId===receipt.reference&&["UNPAID","PENDING","FAILED"].includes(e.previousState??"")&&
   e.nextState==="PAID"&&m?.version==="atomic-credited-settlement-v1"&&m.provider===receipt.provider&&m.reference===receipt.reference&&
   m.paymentIntentId===receipt.paymentIntentId&&m.amountCents===money.chargedCents&&m.grossCents===money.totalCents&&
   m.creditCents===money.creditCents&&m.currency===money.currency;
}

/** New settlements require absence of conflicting prior postings. Strict
 * insert plus exact readback are performed inside the caller's transaction. */
export async function canPostAtomicSettlement(db:SettlementDb,id:string){
 const money=await resolveBookingMoney(id,db,true);
 return !!money&&!await db.ledgerEntry.findFirst({where:{OR:[{bookingId:id},{reference:{in:settlementRefs(id)}}]},select:{id:true}})&&
   !await db.bookingEvent.findFirst({where:{bookingId:id,event:"PAYMENT_CONFIRMED"},select:{id:true}});
}
export async function postAtomicCreditedSettlement(db:SettlementDb,id:string,previousState:string,receipt:{provider:string;reference:string;paymentIntentId:string|null;amountCents:number}){
 const money=await resolveBookingMoney(id,db,true);
 if(!money||money.chargedCents!==receipt.amountCents)throw new Error("Settlement ledger amount mismatch");
 const entries=settlementEntries(money).filter(e=>e.amountCents!==0);
 if(await post(id,money.currency,entries,db,true)!==entries.length)throw new Error("Incomplete settlement ledger");
 await db.bookingEvent.create({data:{bookingId:id,event:"PAYMENT_CONFIRMED",actorType:"PROVIDER",actorId:receipt.reference,
   previousState,nextState:"PAID",metadata:{version:"atomic-credited-settlement-v1",provider:receipt.provider,reference:receipt.reference,
     paymentIntentId:receipt.paymentIntentId,amountCents:money.chargedCents,grossCents:money.totalCents,creditCents:money.creditCents,currency:money.currency}}});
 if(!await matchesAtomicSettlementLedger(db,id,receipt))throw new Error("Settlement ledger readback failed");
}

/**
 * The service was delivered. The held transport fee is released and split
 * between the driver who did the work and the platform.
 *
 * A collection order has no driver: the whole transport component, if any,
 * becomes platform revenue.
 */
export async function postCompletion(bookingId: string, driverId?: string | null) {
  const money = await resolveBookingMoney(bookingId);
  if (!money || money.transportCents <= 0) return 0;

  const rate = driverKeepRate();
  const driverCents = driverId ? driverShareCents(money.transportCents, rate) : 0;
  const platformCents = money.transportCents - driverCents;

  return post(money.bookingId, money.currency, [
    {
      entryType: "TRANSPORT",
      account: "PLATFORM",
      amountCents: money.transportCents,
      reference: `${money.bookingId}:transport-release`,
      detail: "Transport hold released on completion",
    },
    {
      entryType: "DRIVER_EARNING",
      account: "DRIVER",
      amountCents: -driverCents,
      reference: `${money.bookingId}:driver-earning`,
      driverId: driverId ?? null,
      detail: `Driver share at ${(rate * 100).toFixed(1)}% of the transport fee`,
    },
    {
      entryType: "PLATFORM_FEE",
      account: "PLATFORM",
      amountCents: -platformCents,
      reference: `${money.bookingId}:platform-fee`,
      detail: driverId ? "Platform share of the transport fee" : "Transport fee retained, no driver was dispatched",
    },
  ]);
}

/**
 * A full refund reverses exactly what was posted, so the booking nets to zero.
 *
 * Reversing the real entries rather than posting an invented refund line keeps
 * the merchant, driver and platform positions correct. Partial refunds are not
 * handled here: they stay in the operator queue, because how to split a partial
 * refund is a policy decision no one has made.
 */
export async function postFullRefundReversal(bookingId: string, detail?: string) {
  const booking=await prisma.booking.findUnique({where:{id:bookingId},select:{paymentStatus:true,aiAgentLog:true,stripeSessionId:true}});
  if(booking&&knownTestPayment(booking))return 0;
  /**
   * Rewards follow the money, and they follow it from here.
   *
   * Every refund path in the platform already funnels through this function, so
   * putting it here means a new refund path cannot forget: credit earned on the
   * order is taken back, and credit spent on it is returned. It is deliberately
   * after nothing and before nothing critical — a rewards failure must never
   * prevent a refund from being recorded, so it logs and carries on, and both
   * operations are idempotent so the next attempt completes them.
   */
  try {
    const rewards = await import("@/lib/rewards/ledger");
    await rewards.refundRedeemedCredit(bookingId);
    await rewards.clawbackEarnedCredit(bookingId);
  } catch (e) {
    logError("[ledger.refund.rewards]", e, bookingId);
  }

  const existing = await prisma.ledgerEntry.findMany({
    where: { bookingId, reference: { not: { endsWith: ":reversal" } } },
    select: { entryType: true, account: true, amountCents: true, reference: true, vendorId: true, driverId: true, currency: true },
  });
  if (!existing.length) return 0;

  const reversed = await post(bookingId, existing[0].currency, existing.map((entry) => ({
    entryType: entry.entryType === "CHARGE" ? ("REFUND" as const) : ("ADJUSTMENT" as const),
    account: entry.account,
    amountCents: -entry.amountCents,
    reference: `${entry.reference}:reversal`,
    vendorId: entry.vendorId,
    driverId: entry.driverId,
    detail: detail || `Reversal of ${entry.reference}`,
  })));

  return reversed;
}

/** Zero means the booking's money is fully accounted for. */
export async function bookingLedgerBalance(bookingId: string) {
  const entries = await prisma.ledgerEntry.findMany({
    where: { bookingId },
    select: { amountCents: true },
  });
  return entries.reduce((sum, entry) => sum + entry.amountCents, 0);
}
