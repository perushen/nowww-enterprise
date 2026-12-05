import { createHash } from "node:crypto";

export const LIVE_CASH_PROVIDER = "cash-live";

/** This is trusted, server-issued operating policy, not a setting in a cart. */
export type ApprovedCashTerms = {
  vendorId: string;
  merchantOwnerId: string;
  revision: string;
  custody: "MERCHANT_AGENT" | "APPROVED_SETTLEMENT_CUSTODY";
  goodsCommissionBps: number;
  generalDeliveryShareBps: number;
  orderCapCents: number;
  /** Optional fixed fee for this approved outlet and validated road zone, in cents. */
  fixedDeliveryCents?: number;
  expiresAt: string;
};

export class LiveCashError extends Error {
  constructor(public readonly code: string, text: string) {
    super(text);
    this.name = "LiveCashError";
  }
}

export const cashFail = (code: string, message: string): never => { throw new LiveCashError(code, message); };
const integer = (n: unknown): n is number => Number.isSafeInteger(n) && typeof n === "number";
const ref = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{3,96}$/.test(s);
const boundedBps = (n: unknown): n is number => integer(n) && n >= 0 && n <= 10_000;
type Env = Record<string, string | undefined>;

export function approvedCashTerms(env: Env, at: Date): ApprovedCashTerms {
  // No demo actors, preview, or parallel provider setting can open this lane.
  if (env.NOWWW_LIVE_COD_ENABLED !== "true" || env.NODE_ENV !== "production" ||
      env.VERCEL_ENV !== "production" || env.ENTERPRISE_DEMO === "true") {
    return cashFail("DISABLED", "Cash on delivery is not available.");
  }
  let historical: unknown;
  try { historical = JSON.parse(env.NOWWW_LIVE_COD_TERMS ?? "null"); }
  catch { return cashFail("TERMS", "Store cash terms are not verified."); }
  const terms=storedCashTerms(historical);
  if (!Number.isFinite(at.getTime()) || Date.parse(terms.expiresAt) <= at.getTime())
    return cashFail("TERMS", "Store cash terms are not verified or have expired.");
  return terms;
}

// Historical evidence is not permission for new intake or collection.
// Recovery callers must independently authorize the actor/outlet and scope.
export function storedCashTerms(raw:unknown): ApprovedCashTerms {
  const x=raw as ApprovedCashTerms | null;
  if (!x || !ref(x.vendorId) || !ref(x.merchantOwnerId) || !ref(x.revision) ||
      !["MERCHANT_AGENT", "APPROVED_SETTLEMENT_CUSTODY"].includes(x.custody) ||
      !boundedBps(x.goodsCommissionBps) || !boundedBps(x.generalDeliveryShareBps) ||
      !integer(x.orderCapCents) || x.orderCapCents < 100 || x.orderCapCents > 100_000 ||
      (x.fixedDeliveryCents !== undefined && (!integer(x.fixedDeliveryCents) || x.fixedDeliveryCents < 50 || x.fixedDeliveryCents >= x.orderCapCents)) ||
      typeof x.expiresAt !== "string" || !Number.isFinite(Date.parse(x.expiresAt)) ) {
    return cashFail("TERMS", "Store cash terms are not verified or have expired.");
  }
  return { vendorId:x.vendorId, merchantOwnerId:x.merchantOwnerId, revision:x.revision, custody:x.custody,
    goodsCommissionBps:x.goodsCommissionBps, generalDeliveryShareBps:x.generalDeliveryShareBps,
    orderCapCents:x.orderCapCents, expiresAt:x.expiresAt,
    ...(x.fixedDeliveryCents === undefined ? {} : { fixedDeliveryCents:x.fixedDeliveryCents }) };
}

type ShelfLine = { productId: string; name: string; unitCents: number; quantity: number };
export type CashReview = {
  bookingId: string; reviewId: string; currency: "zar"; goodsCents: number;
  deliveryCents: number; totalCents: number; termsRevision: string;
};

export type CashConsent = CashReview & { confirmed: true };

export function cashReview(
  bookingId: string, lines: ShelfLine[], deliveryCents: number, totalCents: number, terms: ApprovedCashTerms,
): CashReview {
  if (!ref(bookingId) || !lines.length || lines.length>20 ||
      !integer(deliveryCents) || deliveryCents <= 0 ||
      (terms.fixedDeliveryCents !== undefined && deliveryCents !== terms.fixedDeliveryCents) ||
      !integer(totalCents) || totalCents <= 0 || totalCents > terms.orderCapCents) {
    return cashFail("AMOUNT", "This order is outside the cash delivery limits.");
  }
  const sorted = [...lines].sort((a,b)=>a.productId.localeCompare(b.productId));
  if (new Set(sorted.map(x=>x.productId)).size!==sorted.length ||
      sorted.some(x=>!ref(x.productId)||!x.name||!integer(x.unitCents)||x.unitCents<50||x.unitCents>terms.orderCapCents||
        !integer(x.quantity)||x.quantity<1||x.quantity>20)) {
    return cashFail("BASKET", "Review the confirmed shelf items again.");
  }
  const goodsCents=sorted.reduce((sum,line)=>sum+line.unitCents*line.quantity,0);
  if(goodsCents+deliveryCents!==totalCents) return cashFail("AMOUNT", "The order total changed. Review it again.");
  const reviewId=createHash("sha256").update(JSON.stringify([
    bookingId,terms.vendorId,terms.merchantOwnerId,terms.revision,terms.custody,
    terms.goodsCommissionBps,terms.generalDeliveryShareBps,terms.expiresAt,
    sorted.map(x=>[x.productId,x.name,x.unitCents,x.quantity]),deliveryCents,totalCents,
  ])).digest("hex");
  return { bookingId, reviewId, currency:"zar", goodsCents, deliveryCents, totalCents, termsRevision:terms.revision };
}

export function verifyCashConsent(review: CashReview, consent: CashConsent) {
  if (consent?.confirmed !== true || consent.bookingId!==review.bookingId || consent.reviewId!==review.reviewId ||
      consent.currency!==review.currency || consent.termsRevision!==review.termsRevision ||
      consent.goodsCents!==review.goodsCents || consent.deliveryCents!==review.deliveryCents ||
      consent.totalCents!==review.totalCents) {
    cashFail("REVIEW_CHANGED", "Cash terms or the total changed. Review and confirm again.");
  }
}

/** Uses the same signed-minor-unit convention as the payout allocation ledger.
 * These are cash accounting allocations only: never link them to auto payouts. */
export function cashAllocations(review: CashReview, terms: ApprovedCashTerms) {
  if(!integer(review.goodsCents)||!integer(review.deliveryCents)||!integer(review.totalCents)||
     review.goodsCents<=0||review.deliveryCents<=0||review.totalCents!==review.goodsCents+review.deliveryCents||
     review.totalCents>terms.orderCapCents||!boundedBps(terms.goodsCommissionBps)||!boundedBps(terms.generalDeliveryShareBps)){
    return cashFail("ALLOCATION","The cash split does not balance.");
  }
  const roundBps=(value:number,bps:number)=>Math.floor((value*bps+5000)/10_000);
  const commission=roundBps(review.goodsCents,terms.goodsCommissionBps);
  const general=roundBps(review.deliveryCents,terms.generalDeliveryShareBps);
  return {
    customerReceivedCents:review.totalCents,
    merchantAllocationCents:review.goodsCents-commission,
    generalAllocationCents:general,
    goodsCommissionCents:commission,
    deliveryMarginCents:review.deliveryCents-general,
    signed:[
      {account:"CUSTOMER",amountCents:review.totalCents},
      {account:"MERCHANT",amountCents:-(review.goodsCents-commission)},
      {account:"DRIVER",amountCents:-general},
      {account:"PLATFORM",amountCents:-(commission+review.deliveryCents-general)},
    ],
  };
}
