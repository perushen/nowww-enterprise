"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  ArrowLeft, ArrowRight,
  MapPin,
  Check,
  Circle,
  ShieldCheck,
  Copy,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { LiveMap } from "@/components/map/live-map";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { ChatOpenButton } from "@/components/chat/chat-open-button";
import { CreditPanel } from "@/components/pay/credit-panel";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Money } from "@/components/ui/money";
import { asPlace, formatRelative } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { apiFetch, useSession } from "@/lib/store";
import { GENERAL_MEANS } from "@/lib/terms";
import { customerOrderLine, canConfirmCollection, matchesCollectionReceipt, matchesCancellationReceipt, matchesHandoverReceipt, isDirectOrderJson, matchesCustomerBooking,canReviewCustomerPayment,paymentReviewHeld,paymentReviewClear,isTestPaymentStatus,type PaymentReviewState } from "@/lib/customer-order-status";

type Booking = {
  paymentReview?: PaymentReviewState;
  canConfirmCollection?: boolean;
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  createdAt: string;
  pickup?: unknown;
  dropoff?: unknown;
  otpCode?: string | null; pickupCode?:string|null; vendorId?:string|null; merchantStatus?:string;
  /** The store, and its address line, for a customer collecting. */
  vendor?: { businessName: string } | null; storeAddress?: string | null;
  fulfillment?: string | null;
  /** Derived by the server: paid, the store has not started, and its window has passed. */
  merchantOverdue?: boolean;
  aiAgentLog?:{route?:{geometry?:{coordinates:[number,number][]}}};
  otpVerified?: boolean;
  driver?: {
    vehicle?: string;
    user?: { name?: string; phone?: string };
    currentLat?: number | null;
    currentLng?: number | null;
  } | null;
};

const TIMELINE = [
  { key: "PENDING", label: "Request received" },
  { key: "ASSIGNED", label: "Admiral assigned" },
  { key: "IN_PROGRESS", label: "Trip / delivery in progress" },
  { key: "ARRIVED", label: "Outside - handover OTP" },
  { key: "COMPLETED", label: "Completed" },
] as const;

/**
 * A collection order never has a General. The store's acknowledgement moves it
 * to IN_PROGRESS while preparing and ARRIVED once ready, which the General
 * timeline used to read as "General is outside".
 */
const COLLECTION_TIMELINE = [
  { key: "PENDING", label: "Order received" },
  { key: "IN_PROGRESS", label: "The store is preparing your order" },
  { key: "ARRIVED", label: "Ready to collect" },
  { key: "COMPLETED", label: "Collected" },
] as const;

function timelineIndex(status: string, steps: readonly { key: string }[]) {
  if (status === "CANCELLED") return -1;
  const i = steps.findIndex((t) => t.key === status);
  return i >= 0 ? i : 0;
}

/** What the customer is tracking, in their words rather than a service code. */
function trackingLabel(type: string) {
  return type === "RIDE" ? "Your ride" : type === "DELIVERY" ? "Your delivery" : "Your order";
}

/** Where an action's error is shown: beside the control that caused it. */
type ActionSpot = "delivery" | "pickup" | "cancel" | "collected";

export default function TrackPage() {
  const params = useParams();
  const account = useSession(state => state.userId);
  return <AccountTrack key={account + ":" + String(params.id || "")} />;
}
function AccountTrack() {
  const params = useParams();
  const router = useRouter();
  const session = useSession();
  const id = String(params.id || "");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * A failed cancel or "New code" is kept apart from `error`. It used to share
   * it, so it showed only when there was no booking at all, and the next poll
   * cleared it four seconds later anyway. It goes when the next action starts.
   */
  const [actionError, setActionError] = useState<{ at: ActionSpot; message: string } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [updated, setUpdated] = useState("");
  /**
   * True while polls are failing to reach the server at all. The last booking
   * stays on screen: this page is open at the door, with the handover code on
   * it, which is exactly where signal drops -- and a dropped poll used to wipe
   * the whole order and tell the customer to sign in with another account.
   */
  const [offline, setOffline] = useState(false);
  const privateAction=useRef(false);
  const readGeneration=useRef(0);
  const ended = booking ? isTestPaymentStatus(booking.paymentStatus)||["COMPLETED", "CANCELLED"].includes(booking.status) : false;
  const watchReview=paymentReviewHeld(booking);

  useEffect(() => {
    // A completed or cancelled order has nothing left to change, so it is not
    // asked about every four seconds for as long as the tab stays open.
    if (!id || (ended&&!watchReview)) return;
    let cancelled = false, sequence = 0;
    const account=useSession.getState().userId;
    const path = `/api/bookings/${encodeURIComponent(id)}?scope=self`;

    async function load() {
      if(privateAction.current)return;
      const generation=readGeneration.current;
      const current=++sequence;
      const valid=()=>!privateAction.current && generation===readGeneration.current && !cancelled && current===sequence && account===useSession.getState().userId;
      let res: Response;
      try {
        res = await apiFetch(path, { cache: "no-store", redirect:"error" });
      } catch {
        // No answer at all. Keep what the customer already has; say it is stale.
        if (valid()) { setOffline(true); setLoading(false); }
        return;
      }
      if (valid()) setOffline(false);
      try {
        const data = await res.json();
        if (!isDirectOrderJson(res,new URL(path,window.location.origin).href) || !matchesCustomerBooking(data,id,account)) throw new Error("Could not verify this order");
        if (valid()) {
          const b = data.booking as Booking;
          setBooking(b); setError(null); setUpdated(new Date().toLocaleTimeString("en-ZA", {hour:"2-digit",minute:"2-digit"}));
        }
      } catch {
        if (valid()) {
          setBooking(null); setError("This request is unavailable. Sign in with the account that placed it, or try again later.");
        }
      } finally {
        if (valid()) setLoading(false);
      }
    }

    // Paused while the tab is hidden, on the customer's data and battery, and
    // asked again straight away on return so what they see is current.
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (timer) return;
      void load();
      timer = setInterval(() => void load(), 4000);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? stop() : start());
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [id, ended, watchReview, refreshAttempt]);

  async function cancelBooking() {
    if (!booking || offline || !paymentReviewClear(booking) || privateAction.current) return;
    privateAction.current=true;readGeneration.current++;
    const account=useSession.getState().userId;const bookingId=booking.id;
    setBooking(b=>b?.id===bookingId?{...b,otpCode:null,pickupCode:null}:b);
    setCancelling(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const path=`/api/bookings/${encodeURIComponent(bookingId)}/cancel?scope=self`;
      const res = await apiFetch(path, {method:"POST",cache:"no-store",redirect:"error"});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Cancel failed");
      if(!account||useSession.getState().userId!==account||!matchesCancellationReceipt(res,data,bookingId,new URL(path,window.location.origin).href,account))throw new Error("Cancellation could not be verified. Refresh your order.");
      // Merged, not replaced: the cancel answer is the bare order, without the
      // General's details or derived fields, and polling stops once it is
      // cancelled, so nothing would fill them back in.
      setBooking((b) => (b?.id===bookingId ? { ...b, ...data.booking } : b));
      if (typeof data.message === "string") setActionNotice(data.message);
    } catch (e) {
      setActionError({ at: "cancel", message: e instanceof Error ? e.message : "Cancel failed" });
    } finally {
      privateAction.current=false;setCancelling(false);setRefreshAttempt(value=>value+1);
    }
  }

  /**
   * The customer confirms they have their collection order. This was only on
   * /orders, so a customer on this page -- the one the "ready to collect"
   * notification opens -- had no way to finish the order, and the store's
   * money stayed unpayable until they found it.
   */
  const [collecting, setCollecting] = useState(false);
  const collectingRef = useRef(false);
  async function confirmCollected() {
    if (!booking || offline || !paymentReviewClear(booking) || privateAction.current || collectingRef.current || !canConfirmCollection(booking)) return;
    collectingRef.current = true;privateAction.current=true;readGeneration.current++;
    setCollecting(true);
    const account = useSession.getState().userId;
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiFetch("/api/agent/collected", { method: "POST", redirect: "error", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId: booking.id, confirmed: true }) });
      const data = await res.json();
      if (!matchesCollectionReceipt(res,data,booking.id,new URL("/api/agent/collected",window.location.origin).href)) throw new Error("Collection could not be verified. Refresh before trying again.");
      if (useSession.getState().userId === account) setActionNotice("Collection confirmed. Refreshing your order.");
    } catch (e) {
      setActionError({ at: "collected", message: e instanceof Error ? e.message : "Collection could not be confirmed" });
    } finally {
      collectingRef.current = false;privateAction.current=false;
      setCollecting(false);
      setBooking(b => b?.id === booking.id ? {...b,canConfirmCollection:false} : b);
      setRefreshAttempt(value=>value+1);
    }
  }

  async function resendOtp(stage: "delivery" | "pickup" = "delivery") {
    if (!booking || offline || !paymentReviewClear(booking) || privateAction.current || booking.fulfillment==="collection") return;
    privateAction.current=true;readGeneration.current++;
    const account=useSession.getState().userId;const bookingId=booking.id;
    // The old code might have been retired even if the renewal answer is lost.
    setBooking(b=>b?.id===bookingId?{...b,...(stage==="pickup"?{pickupCode:null}:{otpCode:null})}:b);
    setOtpBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const path=`/api/bookings/${encodeURIComponent(bookingId)}/otp?scope=self`;
      const res = await apiFetch(path, {
        method: "POST",cache:"no-store",redirect:"error",
        headers: {
          "Content-Type": "application/json",
          ...(session.userId ? { "X-Nowww-User-Id": session.userId } : {}),
        },
        body: JSON.stringify({ action: "resend", stage }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Resend failed");
      if(!account||useSession.getState().userId!==account||!matchesHandoverReceipt(res,data,bookingId,stage,new URL(path,window.location.origin).href,account))throw new Error("New code could not be verified. Refresh your order.");
      if(stage==="pickup")setBooking(b=>b?.id===bookingId?{...b,pickupCode:data.pickupCode}:b);
      if (data.otpCode) {
        setBooking((b) =>
          b?.id===bookingId ? { ...b, otpCode: data.otpCode, otpVerified: false } : b,
        );
      }
    } catch (e) {
      setActionError({ at: stage, message: e instanceof Error ? e.message : "Resend failed" });
    } finally {
      privateAction.current=false;setOtpBusy(false);setRefreshAttempt(value=>value+1);
    }
  }

  async function copyOtp() {
    if (!booking?.otpCode) return;
    try {
      await navigator.clipboard.writeText(booking.otpCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  }

  const pickup = asPlace(booking?.pickup);
  const dropoff = asPlace(booking?.dropoff);
  const isCollection = booking?.fulfillment === "collection";
  const steps = isCollection ? COLLECTION_TIMELINE : TIMELINE;
  const readyToCollect = !offline && canConfirmCollection(booking);
  const step = booking ? timelineIndex(isCollection && booking.status === "ARRIVED" && !readyToCollect ? "PENDING" : booking.status, steps) : 0;
  // The same states the cancel route accepts. Offering the button later only
  // led to "Contact support for a trip or handover already in progress".
  // Once the store has started on it, or a General has taken it, cancelling
  // goes through support (the server refuses it here): no button that can
  // only fail.
  const storeStarted = Boolean(booking?.vendorId) &&
    (booking?.merchantStatus === "PREPARING" || booking?.merchantStatus === "READY" || booking?.status === "ASSIGNED");
  const held=paymentReviewHeld(booking);
  const sandbox=isTestPaymentStatus(booking?.paymentStatus);
  const canCancel = booking && paymentReviewClear(booking) && ["PENDING", "ASSIGNED"].includes(booking.status) && !storeStarted;
  // PENDING too: a payment that failed on the provider's page leaves the order
  // PENDING, and createPaystackCheckout reopens that same attempt's checkout and
  // reference rather than starting a second charge.
  const canPay = booking && !ended && !offline && canReviewCustomerPayment(booking);
  const unpaid=booking?.paymentStatus==="UNPAID"||booking?.paymentStatus==="FAILED";
  // The code completes a handover, so it is shown only once the order is paid
  // for: an unpaid order must not be handed over.
  // Nor on a collection, which the customer confirms themselves at the store:
  // there is no General to show it to.
  const showOtp =
    !held && booking?.otpCode &&
    booking.paymentStatus === "PAID" &&
    !isCollection &&
    !booking.otpVerified &&
    !ended;
  const isOutside = booking?.status === "ARRIVED" && !isCollection;
  const paidThenCancelled = !held&&booking?.status === "CANCELLED" && (booking.paymentStatus === "PAID" || booking.paymentStatus === "REFUNDED");

  // A verified test receipt is a closed simulation, not a route to collect.
  // Never render the live tracking map, handover, merchant or payment controls.
  if(sandbox&&booking)return <AppShell><main id="main-content" className="container-narrow py-12">
    <div className="confirmation-panel surface-panel">
      <span className="eyebrow">TEST RECEIPT</span>
      <h1 aria-live="polite">{held?"Payment under review":booking.paymentStatus==="TEST_REFUNDED"?"Test refund recorded":"Test payment confirmed"}</h1>
      <p>{held?customerOrderLine(booking):booking.paymentStatus==="TEST_REFUNDED"?"No real money was received or returned.":"No real money was charged. No order will be prepared or dispatched."}</p>
      <p className="text-sm text-muted">Reference {booking.id}</p>
      <Link href="/orders" className="action-primary">View orders <ArrowRight className="h-4 w-4"/></Link>
    </div></main></AppShell>;
  return (
    <AppShell>
      <div id="main-content" className="container-app max-w-2xl py-6 sm:py-8">
        <h1 className="text-3xl my-5">{booking ? trackingLabel(booking.type) : "Your request"}</h1>
        {offline && booking && (
          <p role="status" className="mb-3 text-sm text-danger">
            No connection. Showing what we last knew{updated ? ` at ${updated}` : ""}; this will update when you are back online.
          </p>
        )}
        {updated && booking && <p className="text-xs text-muted mb-5">Status last checked at {updated}. Location freshness is shown separately on the map.</p>}
        <Link
          href="/orders"
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted transition hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Orders
        </Link>

        {loading && (
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        )}

        {offline && !booking && !error && (
          <div className="card-surface p-6 text-center text-sm text-danger" role="alert">
            No connection. Your order will appear here when you are back online.
          </div>
        )}

        {error && !booking && (
          <div className="card-surface p-6 text-center text-sm text-danger" role="alert">
            {error}
            <div className="mt-4">
              <Button variant="outline" onClick={() => router.push("/orders")}>
                Back to orders
              </Button>
            </div>
          </div>
        )}

        {booking && (
          <div className="space-y-5">
            {isOutside && (
              <div role="status" className="rounded-2xl border border-violet-400/40 bg-violet-500/15 px-4 py-3 text-sm text-foreground">
                <p className="font-semibold">Admiral is outside</p>
                <p className="mt-1">
                  Your Admiral marked arrival. Share your code only when
                  you meet them face-to-face.
                </p>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center gap-2">
                {readyToCollect ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/20">
                    Ready for collection
                  </span>
                ) : (
                  isCollection && booking.status === "ARRIVED" ? <span>Awaiting confirmation</span> : <StatusBadge status={booking.status} />
                )}
                {held?<StatusBadge status={booking.paymentReview==="REFUND_REVIEW"?"REFUND_REVIEW":"PAYMENT_REVIEW"}/>:booking.paymentStatus&&<StatusBadge status={booking.paymentStatus} />}
                {booking.otpVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/20">
                    <ShieldCheck className="h-3 w-3" />
                    OTP verified
                  </span>
                )}
              </div>
              <p className="mt-2 text-xl font-semibold tracking-tight">
                {customerOrderLine({...booking,canConfirmCollection:readyToCollect})}
              </p>
              <p className="mt-1 font-mono text-xs text-muted">{booking.id}</p>
              <p className="mt-2 text-sm text-muted">
                <Money amount={Number(booking.total)} size="sm" /> ·{" "}
                {formatRelative(booking.createdAt)}
              </p>
            </div>

            {booking.merchantOverdue && !ended && (
              <div className="card-surface border border-amber-400/30 p-4 text-sm">
                The store is taking longer than usual. We&apos;ve asked them and
                are following up. You can cancel for a refund while it
                hasn&apos;t started.
              </div>
            )}

            {actionNotice && (
              <p role="status" className="card-surface p-4 text-sm">
                {actionNotice}
              </p>
            )}

            {showOtp && (
              <div className="card-surface border border-primary/25 bg-primary/5 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                      Handover OTP
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      Show this code to your Admiral when they arrive - never
                      share in chat with strangers.
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
                </div>
                <div className="mt-4 flex items-center gap-3">
                  <p className="font-mono text-4xl font-bold tracking-[0.35em] text-foreground">
                    {booking.otpCode}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyOtp()}
                    className="rounded-full border border-foreground/10 p-2 text-muted transition hover:text-foreground"
                    aria-label="Copy OTP"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
                {copied && (
                  <p className="mt-2 text-xs text-primary">Copied</p>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-4"
                  disabled={otpBusy}
                  onClick={() => void resendOtp()}
                >
                  {otpBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  New code
                </Button>
                {actionError?.at === "delivery" && (
                  <p role="alert" className="mt-2 text-sm text-danger">{actionError.message}</p>
                )}
              </div>
            )}

            {/* Only while the store's part is the whole story: paid, and nobody
                on the road yet. Before payment the store has nothing to do, and
                its old fallback said "Awaiting payment" for any state it did
                not know, including on paid orders. */}
            {!held&&booking.vendorId && booking.status === "PENDING" && booking.paymentStatus === "PAID" && <div className="card-surface p-5"><h2>Merchant preparation</h2><p>{booking.merchantStatus==="PREPARING"?"Preparing your order":booking.merchantStatus==="READY"?(isCollection?"Awaiting confirmation of collection readiness":"Ready for the Admiral to collect"):"Awaiting merchant acceptance"}</p></div>}{!held&&!sandbox&&booking.type==="DELIVERY"&&!booking.vendorId&&booking.pickupCode&&<div className="card-surface p-5"><h2>Sender pickup code</h2><p className="font-mono text-2xl">{booking.pickupCode}</p><p>Share with the Admiral only when the parcel is collected. The recipient uses the separate handover code.</p><button className="text-link" onClick={()=>void resendOtp("pickup")}>Refresh pickup code</button>{actionError?.at==="pickup"&&<p role="alert" className="mt-2 text-sm text-danger">{actionError.message}</p>}</div>}
{/* Trip status timeline */}
            <div className="card-surface p-5">
              {booking.status === "CANCELLED" ? (
                <>
                  <p className="text-sm text-danger">This booking was cancelled.</p>
                  {/* Requested is not received. Only the bank knows when the
                      money appears, so this never says it has arrived. */}
                  {paidThenCancelled && (
                    <div className="mt-3 text-sm">
                      <p className="font-medium">
                        {booking.paymentStatus === "REFUNDED" ? "Refund sent to your bank" : "We're arranging your refund"}
                      </p>
                      <p className="mt-1 text-muted">
                        Your bank decides when it shows on your statement; this can take several business days.
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <ol className="space-y-4">
                  {steps.map((t, i) => {
                    const done = i <= step;
                    const active = i === step;
                    return (
                      <li key={t.key} className="flex gap-3">
                        <span className="mt-0.5">
                          {done ? (
                            <Check
                              className={cn(
                                "h-4 w-4",
                                active ? "text-primary" : "text-muted",
                              )}
                            />
                          ) : (
                            <Circle className="h-4 w-4 text-zinc-700" />
                          )}
                        </span>
                        <div>
                          <p
                            className={cn(
                              "text-sm font-medium",
                              done ? "text-foreground" : "text-muted",
                              active && "text-primary",
                            )}
                          >
                            {t.label}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {readyToCollect && (
              <div className="card-surface p-5">
                <Button className="w-full" disabled={collecting || offline} onClick={() => void confirmCollected()}>
                  {collecting ? <Loader2 className="h-4 w-4 animate-spin" /> : null} I have collected my order
                </Button>
                <p className="mt-2 text-xs text-muted">Tap this once the store has handed it to you.</p>

              </div>
            )}

            {actionError?.at === "collected" && <p role="alert" className="mt-2 text-sm text-danger">{actionError.message}</p>}
            {/* No trip to show for a collection: the customer goes to the store. */}
            {!isCollection && <LiveMap
              bookingId={booking.id}
              live={!ended}
              routeCoords={booking.aiAgentLog?.route?.geometry?.coordinates}
              pickup={{
                lat: pickup?.lat,
                lng: pickup?.lng,
                address: pickup?.address,
              }}
              dropoff={{
                lat: dropoff?.lat,
                lng: dropoff?.lng,
                address: dropoff?.address,
              }}
              height={280}
            />}

            <div className="card-surface space-y-3 p-5 text-sm">
              {isCollection ? (
                <p className="flex gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    <span className="text-muted">Collect at </span>
                    {booking.vendor?.businessName ?? pickup?.address ?? "the store"}
                    {booking.storeAddress ? <span className="block text-muted">{booking.storeAddress}</span> : null}
                  </span>
                </p>
              ) : (
                <>
                  <p className="flex gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                    <span>
                      <span className="text-muted">From </span>
                      {pickup?.address ?? "-"}
                    </span>
                  </p>
                  <p className="flex gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      <span className="text-muted">To </span>
                      {dropoff?.address ?? "-"}
                    </span>
                  </p>
                </>
              )}
              {isCollection ? (
                <p className="border-t border-foreground/10 pt-3 text-muted">
                  You collect this order from the store. No Admiral is involved.
                </p>
              ) : booking.driver ? (
                <div className="border-t border-foreground/10 pt-3">
                  {/* No call button here: the order API returns the General's name
                      and deliberately not their number, so one could only ever
                      render disabled. Messaging is the channel, just below. */}
                  <p className="font-medium">
                    {booking.driver.user?.name ?? "Admiral"}
                  </p>
                  <p className="text-xs text-muted">
                    {booking.driver.vehicle}
                    {isOutside ? " · Outside now" : ""}
                  </p>
                  <p className="text-xs text-muted">Your Admiral: {GENERAL_MEANS}.</p>
                </div>
              ) : (
                <p className="border-t border-foreground/10 pt-3 text-muted">
                  No Admiral has been assigned yet. An Admiral is {GENERAL_MEANS}.
                </p>
              )}
              {/* Messaging keeps the conversation on NOWWW, where support and the
                  audit trail can see it. */}
              <div className="flex flex-wrap gap-2 border-t border-foreground/10 pt-3">
                {booking.driver ? (
                  <ChatOpenButton bookingId={booking.id} kind="CUSTOMER_DRIVER" label="Message Admiral" />
                ) : null}
                {booking.vendorId ? (
                  <ChatOpenButton bookingId={booking.id} kind="CUSTOMER_MERCHANT" label="Message store" />
                ) : null}
              </div>
            </div>

            {canPay && (
              <>
                {/* Before the payment button, not inside it: someone should see
                    what they are about to be charged, not discover a discount on
                    a provider's page. */}
                {/* The page already polls every few seconds, so the panel does
                    not need to reach back into it. Not on a PENDING attempt:
                    credit is refused once a checkout is open, since it would
                    change the amount that checkout was opened for. */}
                {unpaid && <CreditPanel bookingId={booking.id} onChange={()=>setRefreshAttempt(value=>value+1)} />}
                <CheckoutButton bookingId={booking.id} booking={booking} />
              </>
            )}

            {booking.status === "COMPLETED" && (
              <p className="text-sm">
                <Link className="text-primary underline" href="/rewards">See your rewards</Link>
              </p>
            )}

            {actionError?.at === "cancel" && (
              <p role="alert" className="text-sm text-danger">{actionError.message}</p>
            )}

            {canCancel ? (
              <Button
                variant="outline"
                className="w-full"
                disabled={cancelling}
                onClick={() => void cancelBooking()}
              >
                {cancelling ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                Cancel booking
              </Button>
            ) : (
              <p className="text-sm">
                <Link className="text-primary underline" href="/support">Problem with this order? Contact support</Link>
              </p>
            )}
          </div>
        )}
        <p className="text-sm text-muted mt-8">Need help? Keep your request reference when contacting your merchant or assigned Admiral. <Link className="text-primary underline" href="/orders">Return to your orders</Link>.</p>
      </div>
    </AppShell>
  );
}
