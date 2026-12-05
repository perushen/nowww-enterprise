export const CASH_PREPICKUP_WINDOWS = {
  selectedAt: 10 * 60_000,
  merchantAcceptedAt: 30 * 60_000,
  merchantReadyAt: 15 * 60_000,
} as const;

export type CashPrepickupIssue = "STORE_ACCEPTANCE_EXPIRED" | "PREPARATION_EXPIRED" | "DISPATCH_EXPIRED" | "TIMESTAMP_UNVERIFIED";
type StampKey = keyof typeof CASH_PREPICKUP_WINDOWS;
type WindowResult = "OPEN" | "EXPIRED" | "UNVERIFIED";

export function cashWindow(stamp: unknown, key: StampKey, now: number): WindowResult {
  const time = typeof stamp === "string" ? Date.parse(stamp) : NaN;
  const age = now - time;
  if (!Number.isFinite(age) || age < 0) return "UNVERIFIED";
  return age > CASH_PREPICKUP_WINDOWS[key] ? "EXPIRED" : "OPEN";
}

/** Booking projection, not an automatic cancel or a reason to open a new offer. */
export function cashPrepickupIssue(input: {
  status: string; paymentStatus: string; merchantStatus: string; custody: unknown;
  selectedAt: unknown; merchantAcceptedAt: unknown; merchantReadyAt: unknown;
  activeOfferUntil?: unknown; now: number;
}): CashPrepickupIssue | undefined {
  if (input.status !== "PENDING" || input.paymentStatus !== "UNPAID" || input.custody !== "NOT_COLLECTED") return;
  let key: StampKey, expired: CashPrepickupIssue;
  if (input.merchantStatus === "AWAITING_PAYMENT") {
    key = "selectedAt"; expired = "STORE_ACCEPTANCE_EXPIRED";
  } else if (input.merchantStatus === "PREPARING") {
    key = "merchantAcceptedAt"; expired = "PREPARATION_EXPIRED";
  } else if (input.merchantStatus === "READY") {
    // An offer that already exists can still be accepted within its own lifetime.
    if (typeof input.activeOfferUntil === "string" && Date.parse(input.activeOfferUntil) > input.now) return;
    key = "merchantReadyAt"; expired = "DISPATCH_EXPIRED";
  } else return;
  const result = cashWindow(input[key], key, input.now);
  return result === "UNVERIFIED" ? "TIMESTAMP_UNVERIFIED" : result === "EXPIRED" ? expired : undefined;
}

export const cashPrepickupCopy: Record<CashPrepickupIssue,{title:string; customer:string; vendor:string; ops:string}> = {
  STORE_ACCEPTANCE_EXPIRED: {
    title:"Store did not confirm in time",
    customer:"The store did not confirm the basket in time. No cash was collected. You can cancel this order or ask NOWWW support.",
    vendor:"Do not accept or pack this basket. Ops can close the unpaid order.",
    ops:"The merchant acceptance window ended. Check that nothing left the store, then close the unpaid order.",
  },
  PREPARATION_EXPIRED: {
    title:"Preparation window ended",
    customer:"The store did not mark your basket ready in time. No cash was collected. You can cancel this order or ask NOWWW support.",
    vendor:"Do not release the basket. Tell Ops if anything was packed.",
    ops:"Check with the merchant and close this unpaid order before pickup.",
  },
  DISPATCH_EXPIRED: {
    title:"Dispatch window ended",
    customer:"No General accepted before the dispatch window closed. No cash was collected. Cancel this order or ask NOWWW support.",
    vendor:"Keep packed goods at the store. Ops can close the unpaid order.",
    ops:"No active General offer remains. Close the unpaid order and tell the merchant what to do with the goods.",
  },
  TIMESTAMP_UNVERIFIED: {
    title:"Order needs a status check",
    customer:"We couldn’t verify this stage of the order. Do not pay. Ask NOWWW support or cancel if you no longer need it.",
    vendor:"Do not pack or release this basket until Ops verifies its status.",
    ops:"A required timestamp could not be verified. Check the audit trail before closing this order.",
  },
};
