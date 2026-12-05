"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Banknote, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reachFetch, useSession } from "@/lib/store";
import { cashPrepickupCopy, type CashPrepickupIssue } from "@/lib/cash-live/prepickup-window";
import { formatZar } from "@/lib/utils";

type Role = "VENDOR" | "DRIVER" | "ADMIN";
type ReturnAction = "request-return" | "receive-return" | "close-return";
type ReturnState = "REQUESTED" | "RECEIVED" | "CLOSED";
const returnReasons = {
  CUSTOMER_UNAVAILABLE: "Customer unavailable",
  CUSTOMER_DECLINED: "Customer declined delivery",
  DELIVERY_UNSAFE: "Unsafe to complete the delivery",
} as const;
type ReturnReason = keyof typeof returnReasons;
const isReturnAction = (action: Action): action is ReturnAction =>
  action === "request-return" || action === "receive-return" || action === "close-return";

type CountAction = "report-handover-count" | "report-remittance-count";
type CashEvidenceAction = "confirm-tender-returned" | "confirm-remittance-recount" | "record-cash-refund";
type ExceptionAction = CountAction | CashEvidenceAction | "request-cash-refund";
type ExceptionState = "HANDOVER_REVIEW" | "REMITTANCE_REVIEW" | "TENDER_RETURNED" | "RECOUNT_CONFIRMED";
const refundReasons = {
  WRONG_OR_DAMAGED_GOODS: "Wrong or damaged goods",
  ORDER_NOT_RECEIVED: "Order not received",
  AGREED_CANCELLATION: "Agreed cancellation",
} as const;
const isCountAction = (action: Action): action is CountAction =>
  action === "report-handover-count" || action === "report-remittance-count";
const hasCashEvidence = (action: Action): action is CashEvidenceAction =>
  action === "confirm-tender-returned" || action === "confirm-remittance-recount" || action === "record-cash-refund";
const isExceptionAction = (action: Action): action is ExceptionAction =>
  isCountAction(action) || hasCashEvidence(action) || action === "request-cash-refund";

type Action = ExceptionAction | ReturnAction | "merchant-accept" | "merchant-ready" | "merchant-reject" |
  "offer" | "claim" | "pickup" | "arrive" | "ops-cancel" | "collect" | "remit";
type Order = {
  id: string;
  status: string;
  merchantStatus: string;
  paymentStatus: string;
  prePickupIssue?: CashPrepickupIssue;
  totalCents?: number | null;
  custody?: string;
  returnState?: ReturnState;
  exceptionState?: ExceptionState | null;
  exceptionCountedCents?: number | null;
  refundState?: "REQUESTED" | "RECORDED" | null;
  returnReason?: ReturnReason;
  store?: string;
  items?: { name: string; quantity: number; unitCents: number }[];
  reviewId?: string;
  pickupCode?: string;
  offerExpiresAt?: string;
  tripKm?: number;
  dropoffArea?: string;
  pickupAddress?: string;
  dropoffAddress?: string;
  eligibleGeneralIds?: string[];
  actions: Action[];
};
type General = { id: string; label: string };
type Inbox = { role: Role; orders: Order[]; generals?: General[] };
type Proof = { amount?: string; pin?: string; receiptRef?: string; driverId?: string; reason?: string; confirmed?: boolean };

const actionLabels: Record<Action, string> = {
  "request-return": "Start goods return",
  "receive-return": "Confirm goods received",
  "close-return": "Close unpaid return",
  "report-handover-count": "Report cash difference",
  "report-remittance-count": "Report remittance difference",
  "confirm-tender-returned": "Confirm tender returned",
  "confirm-remittance-recount": "Confirm exact cash recount",
  "request-cash-refund": "Request full cash refund",
  "record-cash-refund": "Record physical cash refund",
  "merchant-accept": "Accept order",
  "merchant-ready": "Mark packed",
  "merchant-reject": "Reject order",
  offer: "Send offer",
  claim: "Accept offer",
  pickup: "Verify pickup",
  arrive: "Confirm arrival",
  "ops-cancel": "Cancel before pickup",
  collect: "Record cash collected",
  remit: "Record cash remitted",
};
const roleActions: Record<Role, Action[]> = {
  VENDOR: ["merchant-accept", "merchant-ready", "merchant-reject", "receive-return"],
  DRIVER: ["claim", "pickup", "arrive", "collect", "request-return", "report-handover-count"],
  ADMIN: ["offer", "ops-cancel", "remit", "close-return", "report-remittance-count", "confirm-tender-returned",
    "confirm-remittance-recount", "request-cash-refund", "record-cash-refund"],
};
const roleCopy: Record<Role, string> = {
  VENDOR: "Accept the reviewed basket only when the exact items and prices are in stock. Keep the pickup PIN private until handover.",
  DRIVER: "Take an offer, verify store pickup and arrival, then record the cash only after the customer pays in person.",
  ADMIN: "Target an eligible General and reconcile cash only after you have independently verified the amount and receipt.",
};
const inputClass = "block h-11 w-full rounded-xl border border-foreground/15 bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/55";
const money = (cents: number) => formatZar(cents / 100);
const reviewedAmount = (o: Order) => typeof o.totalCents === "number" && Number.isSafeInteger(o.totalCents) && o.totalCents > 0 ? o.totalCents : undefined;

// Parse an exact amount in minor units, not a floating-point approximation.
export function cashInputCents(value: string, allowZero = false): number | null {
  const match = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return cents >= (allowZero ? 0 : 1) && cents <= 100000 ? cents : null;
}

const countedAmount = (order: Order) =>
  typeof order.exceptionCountedCents === "number" && Number.isSafeInteger(order.exceptionCountedCents) &&
    order.exceptionCountedCents >= 0 ? order.exceptionCountedCents : undefined;
const hasOpenCount = (order: Order) => order.exceptionState === "HANDOVER_REVIEW" || order.exceptionState === "REMITTANCE_REVIEW";

function statusText(order: Order) {
  if (order.prePickupIssue && cashPrepickupCopy[order.prePickupIssue]) return cashPrepickupCopy[order.prePickupIssue].title;
  if (order.refundState === "RECORDED") return "Physical cash refund recorded";
  if (order.refundState === "REQUESTED") return "Cash refund requested, not recorded";
  if (order.exceptionState === "HANDOVER_REVIEW") return "Handover count under review";
  if (order.exceptionState === "REMITTANCE_REVIEW") return "Remittance count under review";
  if (order.returnState === "CLOSED") return "Unpaid return closed";
  if (order.returnState === "RECEIVED") return "Goods received at the store";
  if (order.returnState === "REQUESTED") return "Goods return in progress";
  if (order.exceptionState === "TENDER_RETURNED") return "Tender returned; goods return pending";
  if (order.exceptionState === "RECOUNT_CONFIRMED" && order.custody !== "REMITTED") return "Exact recount verified; remittance pending";
  if (order.custody === "REMITTED") return "Cash reconciled";
  if (order.custody === "WITH_GENERAL") return "Cash with General";
  if (order.status === "CANCELLED") return "Cancelled";
  if (order.status === "COMPLETED") return "Delivered";
  if (order.status === "ARRIVED") return "At delivery address";
  if (order.status === "IN_PROGRESS") return "On the way";
  if (order.status === "ASSIGNED") return "Assigned to a General";
  if (order.offerExpiresAt) return "Offer awaiting acceptance";
  if (order.merchantStatus === "READY") return "Packed and ready";
  if (order.merchantStatus === "PREPARING") return "Preparing";
  return "Waiting for store";
}

function controls(order: Order, action: Action, proof: Proof, generals: General[]) {
  const payload: Record<string, unknown> = { bookingId: order.id };
  let endpoint = "/api/cash-live/fulfilment";
  const amountCents = cashInputCents(proof.amount || "");
  const pin = proof.pin || "";
  if (isExceptionAction(action)) {
    if (!proof.confirmed) return null;
    endpoint = "/api/cash-live/exception";
    Object.assign(payload, { action, confirmed: true });
    if (isCountAction(action)) {
      const countedCents = cashInputCents(proof.amount ?? "", true);
      const expected = reviewedAmount(order);
      if (expected === undefined || countedCents === null || countedCents === expected || hasOpenCount(order)) return null;
      payload.countedCents = countedCents;
    } else if (hasCashEvidence(action)) {
      const target = action === "confirm-tender-returned" ? countedAmount(order) : reviewedAmount(order);
      const exact = cashInputCents(proof.amount ?? "", action === "confirm-tender-returned");
      const receiptRef = proof.receiptRef?.trim();
      if (target === undefined || exact === null || exact !== target || !receiptRef ||
          !/^[a-zA-Z0-9_-]{3,120}$/.test(receiptRef)) return null;
      if (action === "confirm-tender-returned" && order.exceptionState !== "HANDOVER_REVIEW") return null;
      if (action === "confirm-remittance-recount" && order.exceptionState !== "REMITTANCE_REVIEW") return null;
      if (action === "record-cash-refund" && order.refundState !== "REQUESTED") return null;
      Object.assign(payload, { amountCents: exact, receiptRef });
    } else {
      if (!proof.reason || !Object.prototype.hasOwnProperty.call(refundReasons, proof.reason) ||
          order.refundState || reviewedAmount(order) === undefined) return null;
      payload.reason = proof.reason;
    }
  } else if (isReturnAction(action)) {
    if (!proof.confirmed || order.paymentStatus !== "UNPAID" || order.custody !== "NOT_COLLECTED") return null;
    if (action === "request-return" && (order.returnState || !["IN_PROGRESS", "ARRIVED"].includes(order.status) ||
        !proof.reason || !Object.prototype.hasOwnProperty.call(returnReasons, proof.reason))) return null;
    if (action === "receive-return" && order.returnState !== "REQUESTED") return null;
    if (action === "close-return" && order.returnState !== "RECEIVED") return null;
    endpoint = "/api/cash-live/recovery";
    Object.assign(payload, { action, confirmed: true, ...(action === "request-return" ? { reason: proof.reason } : {}) });
  } else if (action === "collect" || action === "remit") {
    if (!proof.confirmed || amountCents === null || amountCents !== reviewedAmount(order)) return null;
    endpoint = action === "collect" ? "/api/drivers/jobs/cash-collect" : "/api/admin/operations/cash-remit";
    if (action === "collect") {
      if (!/^\d{6}$/.test(pin)) return null;
      Object.assign(payload, { amountCents, pin, confirmed: true });
    } else {
      const receiptRef = proof.receiptRef?.trim();
      if (!receiptRef || !/^[a-zA-Z0-9_-]{3,120}$/.test(receiptRef)) return null;
      Object.assign(payload, { amountCents, receiptRef, confirmed: true });
    }
  } else {
    payload.action = action;
    if (action === "merchant-accept" || action === "merchant-ready") {
      if (!proof.confirmed || !order.reviewId) return null;
      Object.assign(payload, { reviewId: order.reviewId, packed: true });
    } else if (action === "merchant-reject") {
      if (!proof.confirmed || (proof.reason !== "STOCK_UNAVAILABLE" && proof.reason !== "STORE_UNAVAILABLE")) return null;
      payload.reason = proof.reason;
    } else if (action === "offer") {
      if (!proof.driverId || !generals.some(g => g.id === proof.driverId)) return null;
      payload.driverId = proof.driverId;
    } else if (action === "pickup") {
      if (!/^\d{6}$/.test(pin)) return null;
      payload.pin = pin;
    } else if (action === "ops-cancel") {
      if (!proof.confirmed) return null;
      payload.confirmed = true;
    }
  }
  return { endpoint, payload };
}

function ActionControl({ order, action, generals, busy, onSubmit }: {
  order: Order; action: Action; generals: General[]; busy: boolean;
  onSubmit: (action: Action, expected: ReturnType<typeof controls>) => Promise<boolean>;
}) {
  const formId = useId();
  const [proof, setProof] = useState<Proof>({});
  const change = (value: Partial<Proof>) => setProof(prev => ({ ...prev, ...value }));
  const prepared = controls(order, action, proof, generals);
  const countReport = isCountAction(action);
  const evidence = hasCashEvidence(action);
  const hasMoney = action === "collect" || action === "remit" || countReport || evidence;
  const expected = action === "confirm-tender-returned" ? countedAmount(order) : reviewedAmount(order);
  const entered = cashInputCents(proof.amount ?? "", countReport || action === "confirm-tender-returned");
  const amountInvalid = proof.amount && (entered === null || expected === undefined || (countReport ? entered === expected : entered !== expected));
  const amountLabel = countReport ? "Cash actually counted (ZAR)" : action === "confirm-tender-returned" ? "Cash physically returned (ZAR)" :
    action === "record-cash-refund" ? "Cash physically refunded (ZAR)" : action === "collect" ? "Cash received (ZAR)" : "Cash verified (ZAR)";
  const hasPin = action === "pickup" || action === "collect";
  const requiresConfirm = isExceptionAction(action) || isReturnAction(action) || hasMoney || action.startsWith("merchant-") || action === "ops-cancel";
  const detail = hasMoney || hasPin || requiresConfirm || action === "offer";
  const checkbox = ({
    "merchant-accept": "I checked that all reviewed items are available at the listed prices.",
    "merchant-ready": "I packed the exact reviewed basket and it is ready for pickup.",
    "merchant-reject": "I confirm this order cannot be fulfilled.",
    "request-return": "No cash was collected. I still have the goods and will return them to the store.",
    "receive-return": "I physically received all the goods for this order at the store.",
    "close-return": "I verified the store received the goods and no cash was collected.",
    collect: "I have counted and received this exact amount from the customer.",
    remit: "I independently verified the cash and its custody receipt.",
    "ops-cancel": "Pickup has not taken place and no cash has been collected.",
    "report-handover-count": "I personally counted this amount at handover. I will not complete the cash collection.",
    "report-remittance-count": "I personally counted this amount at remittance. I will not confirm the remittance.",
    "confirm-tender-returned": "I independently verified the reported tender was returned and no cash remains in custody.",
    "confirm-remittance-recount": "I independently recounted and verified the exact approved order amount.",
    "request-cash-refund": "I verified the reason and request a full physical cash refund. No cash has been recorded as refunded.",
    "record-cash-refund": "I independently verified that the exact full amount was physically refunded and checked its receipt.",
  } as Partial<Record<Action, string>>)[action];

  const submitting = useRef(false);
  const run = async () => {
    if (!prepared || busy || submitting.current) return;
    submitting.current = true;
    // Never retain PINs or receipt inputs across requests or offer/amount changes.
    setProof({});
    try { await onSubmit(action, prepared); } finally { submitting.current = false; }
  };

  if (!detail) {
    return <Button variant={action === "arrive" ? "outline" : "default"} disabled={busy} onClick={() => void run()}>{actionLabels[action]}</Button>;
  }

  return (
    <details className="rounded-xl border border-foreground/12 px-3 py-2.5">
      <summary className="min-h-9 cursor-pointer py-2 text-sm font-semibold">{actionLabels[action]}</summary>
      <form onSubmit={e => { e.preventDefault(); void run(); }} autoComplete="off" className="space-y-3 py-2">
        <fieldset disabled={busy} className="space-y-3">
          {hasMoney && <label className="block space-y-1 text-sm font-medium" htmlFor={formId + "-amount"}>
            <span>{amountLabel}</span>
            <input id={formId + "-amount"} className={inputClass} value={proof.amount ?? ""} inputMode="decimal" maxLength={7}
              onChange={e => change({ amount: e.target.value, confirmed: false })} placeholder="0.00" />
            {amountInvalid && <span className="block text-xs text-danger">{countReport ?
              "Enter the actual count, including zero if none. Use the standard action if it matches the order." :
              expected !== undefined ? `Enter the exact amount: ${money(expected)}.` : "The amount to verify is unavailable. Refresh and contact Ops."}</span>}
          </label>}
          {hasPin && <label className="block space-y-1 text-sm font-medium" htmlFor={formId + "-pin"}>
            <span>{action === "pickup" ? "Store handover PIN" : "Customer handover PIN"}</span>
            <input id={formId + "-pin"} className={inputClass} type="password" value={proof.pin ?? ""} inputMode="numeric" maxLength={6}
              onChange={e => change({ pin: e.target.value, confirmed: false })} />
          </label>}
          {(action === "remit" || evidence) && <label className="block space-y-1 text-sm font-medium" htmlFor={formId + "-receipt"}>
            <span>{action === "remit" ? "Custody receipt reference" : "Physical evidence receipt reference"}</span>
            <input id={formId + "-receipt"} className={inputClass} value={proof.receiptRef ?? ""} maxLength={120}
              onChange={e => change({ receiptRef: e.target.value, confirmed: false })} aria-describedby={formId + "-receipt-hint"} />
            <span id={formId + "-receipt-hint"} className="block text-xs text-muted">Use a reference of 3–120 letters, numbers, dashes or underscores.</span>
          </label>}
          {action === "offer" && <label className="block space-y-1 text-sm font-medium">
            <span>Eligible General</span>
            <select value={proof.driverId ?? ""} className={inputClass} onChange={e => change({ driverId: e.target.value })}>
              <option value="">{generals.length ? "Select a General" : "No eligible General right now"}</option>
              {generals.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
          </label>}
          {action === "request-return" && <label className="block space-y-1 text-sm font-medium">
            <span>Why couldn’t you deliver?</span>
            <select value={proof.reason ?? ""} className={inputClass} onChange={e => change({ reason: e.target.value, confirmed: false })}>
              <option value="">Choose a reason</option>
              {Object.entries(returnReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <span className="block text-xs text-muted">Keep the goods with you. If you accepted any cash or can’t take the goods back safely, stop and contact Ops.</span>
          </label>}
          {action === "receive-return" && <p className="text-xs text-muted">Don’t confirm missing or damaged goods. Contact Ops if the return doesn’t match.</p>}
          {isExceptionAction(action) && <p className="text-xs text-muted">
            {action === "request-cash-refund" && expected !== undefined ? `Full refund requested: ${money(expected)}. ` : ""}
            This records staff evidence only. NOWWW will not move cash or send a payment.
          </p>}
          {action === "request-cash-refund" && <label className="block space-y-1 text-sm font-medium">
            <span>Refund reason</span>
            <select value={proof.reason ?? ""} className={inputClass} onChange={e => change({ reason: e.target.value, confirmed: false })}>
              <option value="">Choose a reason</option>
              {Object.entries(refundReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>}
          {action === "merchant-reject" && <label className="block space-y-1 text-sm font-medium">
            <span>Reason</span>
            <select value={proof.reason ?? ""} className={inputClass} onChange={e => change({ reason: e.target.value, confirmed: false })}>
              <option value="">Choose a reason</option>
              <option value="STOCK_UNAVAILABLE">Required stock is unavailable</option>
              <option value="STORE_UNAVAILABLE">The store cannot fulfil the order</option>
            </select>
          </label>}
          {checkbox && <label className="flex min-h-11 items-center gap-3 text-sm">
            <input className="h-4 w-4 shrink-0 accent-primary" type="checkbox" checked={proof.confirmed ?? false}
              onChange={e => change({ confirmed: e.target.checked })} />
            <span>{checkbox}</span>
          </label>}
          <Button type="submit" variant={action.endsWith("reject") || action.endsWith("cancel") ? "outline" : "default"} disabled={busy || !prepared}>
            {actionLabels[action]}
          </Button>
        </fieldset>
      </form>
    </details>
  );
}

function CashInbox({ role, userId, accountRole }: { role: Role; userId: string; accountRole: string }) {
  const heading = useId();
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [clock, setClock] = useState(0);
  const mutation = useRef(false);
  const refreshRequest = useRef<AbortController | null>(null);
  const mutationRequest = useRef<AbortController | null>(null);

  const reload = useCallback(async (afterAction = false) => {
    if (mutation.current && !afterAction) return false;
    refreshRequest.current?.abort();
    const request = new AbortController();
    refreshRequest.current = request;
    try {
      const res = await reachFetch("/api/cash-live/staff", { signal: request.signal, cache: "no-store", credentials: "same-origin" });
      if (request.signal.aborted) return false;
      if (res.status === 404 || res.status === 401 || res.status === 403) {
        setInbox(null);
        setError("");
        return false;
      }
      if (!res.ok) throw new Error();
      const data = await res.json() as Inbox;
      if (request.signal.aborted) return false;
      if (data.role !== role || !Array.isArray(data.orders)) {
        setInbox(null);
        setError("");
        return false;
      }
      setClock(Date.now());
      setInbox(data);
      if (!afterAction) setError("");
      return true;
    } catch {
      if (!request.signal.aborted) setError("The cash queue could not be refreshed. Check your connection and refresh before recording anything.");
      return false;
    } finally {
      if (refreshRequest.current === request) refreshRequest.current = null;
    }
  }, [role]);

  const visible = inbox !== null;
  useEffect(() => {
    const initial = window.setTimeout(() => void reload(), 0);
    return () => {
      window.clearTimeout(initial);
      refreshRequest.current?.abort();
      mutationRequest.current?.abort();
    };
  }, [reload]);
  useEffect(() => {
    if (!visible) return;
    const onVisible = () => { if (!document.hidden) void reload(); };
    const timer = window.setInterval(onVisible, 6000);
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [visible, reload]);
  useEffect(() => {
    const next = inbox?.orders.filter(o => o.offerExpiresAt)
      .map(o => Date.parse(o.offerExpiresAt!)).filter(n => Number.isFinite(n) && n > clock).sort((a, b) => a - b)[0];
    if (!next) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [inbox, clock]);

  async function submit(action: Action, prepared: ReturnType<typeof controls>) {
    const session = useSession.getState();
    if (session.userId !== userId || session.role !== accountRole || mutation.current || !prepared || error) return false;
    mutation.current = true;
    refreshRequest.current?.abort();
    const controller = new AbortController();
    mutationRequest.current = controller;
    setPending(true);
    setNotice("");
    let accepted = false;
    try {
      const result = await reachFetch(prepared.endpoint, {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(prepared.payload),
      });
      if (controller.signal.aborted) return false;
      if (!result.ok) {
        const data = await result.json().catch(() => null);
        setError(typeof data?.error === "string" ? data.error.slice(0, 220) :
          "This action was not verified. Refresh the order before trying again.");
      } else {
        const data = await result.json().catch(() => null);
        if (controller.signal.aborted) return false;
        if (data?.ok !== true) {
          setError("The result is unknown. Check the updated cash queue before submitting again.");
          return false;
        }
        accepted = true;
        setNotice(action === "collect" ? "Cash collection recorded." : action === "remit" ?
          "Cash remittance recorded." : action === "request-return" ?
          "Return recorded. Keep the goods with you until the store takes them back." : action === "receive-return" ?
          "Goods receipt recorded. Ops still needs to close this unpaid order." : action === "close-return" ?
          "Unpaid return closed. No cash was collected." : isCountAction(action) ?
          "Observed count recorded for review. No payment action was taken." : action === "confirm-tender-returned" ?
          "Evidence of returned tender recorded. Follow the goods return process." : action === "confirm-remittance-recount" ?
          "Exact recount recorded. Remittance still needs confirmation." : action === "request-cash-refund" ?
          "Full refund requested. No refund recorded yet." : action === "record-cash-refund" ?
          "Evidence of the independently verified physical refund was recorded." : "Action recorded.");
      }
    } catch {
      if (controller.signal.aborted) return false;
      setError("The result is unknown. Check the updated cash queue before submitting again.");
    } finally {
      if (!controller.signal.aborted) {
        await reload(true);
        if (!controller.signal.aborted) setPending(false);
      }
      mutation.current = false;
      if (mutationRequest.current === controller) mutationRequest.current = null;
    }
    return accepted;
  }

  // No panel, mock data or disabled states on a deployment where cash is off.
  if (!inbox) return null;
  const generals = inbox.generals ?? [];
  return (
    <section aria-labelledby={heading} className="card-surface mb-6 min-w-0 space-y-4 rounded-2xl border border-foreground/10 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
            <Banknote className="h-4 w-4" aria-hidden="true" /> Cash on delivery
          </p>
          <h2 id={heading} className="text-xl font-semibold">{role === "ADMIN" ? "Cash custody and dispatch" : "Your cash delivery queue"}</h2>
          <p className="mt-1 max-w-prose text-sm text-muted">{roleCopy[role]}</p>
        </div>
        <Button variant="outline" disabled={pending} onClick={() => void reload()}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
        </Button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-danger/35 p-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {inbox.orders.length === 0 && <p className="rounded-xl border border-foreground/10 p-4 text-sm text-muted">No cash deliveries need your attention.</p>}
      <ul className="space-y-3" aria-busy={pending}>
        {inbox.orders.map(order => {
          const total = reviewedAmount(order);
          const prePickup = order.prePickupIssue ? cashPrepickupCopy[order.prePickupIssue] : undefined;
          const expiry = order.offerExpiresAt ? Date.parse(order.offerExpiresAt) : NaN;
          const expired = Number.isFinite(expiry) && expiry <= clock;
          const eligible = order.eligibleGeneralIds === undefined ?
            generals : generals.filter(general => order.eligibleGeneralIds?.includes(general.id));
          const actions = order.actions.filter(action => {
            if (!roleActions[role].includes(action) || (action === "claim" && expired)) return false;
            if (order.refundState === "RECORDED") return false;
            if (order.refundState === "REQUESTED") return action === "record-cash-refund";
            if (order.exceptionState === "HANDOVER_REVIEW") return action === "confirm-tender-returned";
            if (order.exceptionState === "REMITTANCE_REVIEW") return action === "confirm-remittance-recount";
            if (order.exceptionState === "TENDER_RETURNED" && !order.returnState) return action === "request-return";
            if (order.returnState === "REQUESTED") return action === "receive-return";
            if (order.returnState === "RECEIVED") return action === "close-return";
            if (order.returnState === "CLOSED") return false;
            return action !== "receive-return" && action !== "close-return";
          });
          return (
            <li key={order.id} className="min-w-0 space-y-3 rounded-2xl border border-foreground/12 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words text-sm font-semibold">{order.store || "Cash delivery"}</h3>
                  <p className="mt-1 text-xs text-muted">Order {order.id.length > 12 ? order.id.slice(-8).toUpperCase() : order.id} · {expired ? "Offer expired" : statusText(order)}</p>
                </div>
                {!order.returnState && total !== undefined && <p className="text-sm font-semibold">{money(total)} <span className="font-normal text-muted">{order.refundState === "RECORDED" ? "physical refund recorded" :
                  order.refundState === "REQUESTED" ? "original cash total" : hasOpenCount(order) ? "expected cash" :
                  (order.exceptionState === "TENDER_RETURNED" || prePickup) ? "order total, not collected" :
                  order.paymentStatus === "PAID" ? "cash recorded" : "cash due"}</span></p>}
              </div>
              {prePickup && role !== "DRIVER" && (
                <div className="rounded-xl border border-warning/40 p-3 text-sm" role="status">
                  {role === "ADMIN" ? prePickup.ops : prePickup.vendor}
                </div>
              )}
              {(hasOpenCount(order) || order.refundState) && <div role="note" className="rounded-xl border border-foreground/12 p-3 text-sm text-muted">
                {hasOpenCount(order) ? <>
                  {countedAmount(order) !== undefined && <p>Observed count: {money(countedAmount(order)!)}</p>}
                  <p>Stop the cash handover or remittance until Ops verifies the difference.</p>
                </> : <p>{order.refundState === "REQUESTED" ? "An independent operator must verify the actual cash refund and receipt before it can be recorded." : "Physical refund evidence is recorded. No electronic refund was sent."}</p>}
              </div>}
              {order.returnState && <div className="rounded-xl border border-foreground/12 p-3 text-sm" role="note">
                {order.returnReason && returnReasons[order.returnReason] && <p>Reason: {returnReasons[order.returnReason]}</p>}
                <p className="text-muted">{order.returnState === "REQUESTED" ? "The store still needs to confirm receipt. Do not collect cash." :
                  order.returnState === "RECEIVED" ? "The store confirmed receipt. Ops must close the unpaid order." : "No cash was collected."}</p>
              </div>}
              {order.items && order.items.length > 0 && (
                <ul aria-label="Reviewed basket" className="grid gap-1 border-t border-foreground/10 pt-3 text-sm">
                  {order.items.map((item, i) => <li key={i} className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words">{item.quantity} × {item.name}</span>
                    <span className="shrink-0 tabular-nums">{money(item.unitCents * item.quantity)}</span>
                  </li>)}
                </ul>
              )}
              {(order.pickupAddress || order.dropoffAddress || order.dropoffArea || typeof order.tripKm === "number") &&
                <dl className="space-y-1 break-words text-sm">
                  {order.pickupAddress && <div><dt className="inline font-medium">Pickup: </dt><dd className="inline">{order.pickupAddress}</dd></div>}
                  {order.dropoffAddress ? <div><dt className="inline font-medium">Delivery: </dt><dd className="inline">{order.dropoffAddress}</dd></div> :
                    order.dropoffArea && <div><dt className="inline font-medium">Delivery area: </dt><dd className="inline">{order.dropoffArea}</dd></div>}
                  {typeof order.tripKm === "number" && Number.isFinite(order.tripKm) && <div><dt className="inline font-medium">Road distance: </dt><dd className="inline">{order.tripKm.toFixed(1)} km</dd></div>}
                </dl>}
              {role === "VENDOR" && order.status === "ASSIGNED" && order.pickupCode && /^\d{6}$/.test(order.pickupCode) &&
                <details className="rounded-xl border border-foreground/12 px-3 py-2">
                  <summary className="min-h-9 cursor-pointer py-2 text-sm font-semibold">Show store handover PIN</summary>
                  <p className="font-mono text-lg tracking-widest">{order.pickupCode}</p>
                  <p className="py-2 text-xs text-muted">Show this only to the assigned General at physical pickup.</p>
                </details>}
              {actions.length > 0 && (
                <div className="grid gap-2">
                  {actions.map(action => <ActionControl key={[action, order.status, order.merchantStatus, order.reviewId, order.totalCents, order.returnState, order.returnReason].join(":")}
                    order={order} action={action} generals={eligible} busy={pending || Boolean(error)} onSubmit={submit} />)}
                </div>)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function CashStaffPanel({ role }: { role: Role }) {
  const userId = useSession(s => s.userId);
  const accountRole = useSession(s => s.role);
  return <CashInbox key={role + ":" + accountRole + ":" + userId} role={role} userId={userId} accountRole={accountRole} />;
}
