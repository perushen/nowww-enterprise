"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  ArrowLeft,
  MapPin,
  Check,
  Circle,
  ShieldCheck,
  Copy,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { cashPrepickupCopy, type CashPrepickupIssue } from "@/lib/cash-live/prepickup-window";
import { pickupFixIsCurrent } from "@/lib/ride/pickup-tracking";
import { rideRequestPhase, type RideRequestPhase } from "@/lib/ride/request-progress";
import { RideRequestProgress } from "@/components/ride/ride-request-progress";
import { JourneyMeter } from "@/components/journey/journey-meter";
import { PickupBrief } from "@/components/ride/pickup-brief";
import { usePickupTracking } from "@/components/ride/use-pickup-tracking";
import { LiveMap } from "@/components/map/live-map";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { ChatOpenButton } from "@/components/chat/chat-open-button";
import { CreditPanel } from "@/components/pay/credit-panel";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Money } from "@/components/ui/money";
import { asPlace, formatRelative, formatZar } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { reachFetch, apiFetch, useSession } from "@/lib/store";
import { GENERAL_MEANS } from "@/lib/terms";
import { customerOrderLine } from "@/lib/customer-order-status";

type Booking = {
  cashRehearsal?: boolean;
  cashLive?: boolean;
  cashHandoverHold?: boolean;
  cashWindowIssue?: CashPrepickupIssue;
  cashReturnState?: "REQUESTED" | "RECEIVED" | "CLOSED";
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
  aiAgentLog?:{testMode?:boolean;productId?:string;route?:{geometry?:{coordinates:[number,number][]}}};
  otpVerified?: boolean;
  rideRequestPhase?: RideRequestPhase;
  ridePickup?: "paused" | "unavailable" | "vehicle_unverified" | "location_unverified" | "on_the_way" | "near_pickup";
  driver?: {
    id?: string;
    vehicle?: string;
    plate?: string;
    user?: { name?: string; phone?: string };
    currentLat?: number | null;
    currentLng?: number | null;
  } | null;
};

const TIMELINE = [
  { key: "PENDING", label: "Request received" },
  { key: "ASSIGNED", label: "General assigned" },
  { key: "IN_PROGRESS", label: "Trip / delivery in progress" },
  { key: "ARRIVED", label: "Outside - handover OTP" },
  { key: "COMPLETED", label: "Completed" },
] as const;

/**
 * A collection order never has a General. The store's acknowledgement moves it
 * to IN_PROGRESS while preparing and ARRIVED once ready, which the General
 * timeline used to read as "General is outside".
 */
const PASSENGER_TIMELINE = [
  { key:"PENDING", label:"Request received" },
  { key:"ASSIGNED", label:"General found" },
  { key:"IN_PROGRESS", label:"On your way" },
  { key:"ARRIVED", label:"At your destination" },
  { key:"COMPLETED", label:"Ride completed" },
] as const;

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
  const router = useRouter();
  const session = useSession();
  const id = String(params.id || "");
  const [loadedBooking, setBooking] = useState<Booking | null>(null);
  const [loadedFor, setLoadedFor] = useState<string|null>(null);
  const booking = loadedFor === (session.userId ?? null) ? loadedBooking : null;
  const [error, setError] = useState<string | null>(null);
  /**
   * A failed cancel or "New code" is kept apart from `error`. It used to share
   * it, so it showed only when there was no booking at all, and the next poll
   * cleared it four seconds later anyway. It goes when the next action starts.
   */
  const [actionError, setActionError] = useState<{ at: ActionSpot; message: string } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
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
  const ended = booking ? ["COMPLETED", "CANCELLED"].includes(booking.status) : false;

  // A cancelled ride can still transition from paid to refunded.
  const watchRefund = booking?.type === "RIDE" && booking.status === "CANCELLED" &&
    (booking.paymentStatus === "PAID" || booking.paymentStatus === "PENDING");
  useEffect(() => {
    if (!id || (ended && !watchRefund)) return;
    let cancelled = false;
    let loadingPoll = false;

    async function loadBooking() {
      let res: Response;
      try {
        res = await (process.env.NEXT_PUBLIC_SUPABASE_URL ? reachFetch : apiFetch)(`/api/bookings/${id}`, { cache: "no-store" });
      } catch {
        // No answer at all. Keep what the customer already has; say it is stale.
        if (!cancelled) { setOffline(true); setLoading(false); }
        return;
      }
      if (res.status >= 500 || res.status === 429) {
        if (!cancelled) { setOffline(true); setLoading(false); }
        return;
      }
      if (!cancelled) setOffline(false);
      try {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Not found");
        if (!cancelled) {
          const b = data.booking as Booking;
          setLoadedFor(session.userId ?? null);
          setBooking(current => current?.id === b.id && current.status === "CANCELLED" &&
            (b.status !== "CANCELLED" || (current.paymentStatus === "REFUNDED" && b.paymentStatus !== "REFUNDED"))
            ? current : b); setError(null); setUpdated(new Date().toLocaleTimeString("en-ZA", {hour:"2-digit",minute:"2-digit"}));
        }
      } catch {
        if (!cancelled) {
          setBooking(null); setError("This request is unavailable. Sign in with the account that placed it, or try again later.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    async function load() {
      if (loadingPoll) return;
      loadingPoll = true;
      try { await loadBooking(); } finally { loadingPoll = false; }
    }

    // Paused while the tab is hidden, on the customer's data and battery, and
    // asked again straight away on return so what they see is current.
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (timer) return;
      void load();
      timer = setInterval(() => void load(), watchRefund ? 30_000 : 4000);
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
  }, [id, ended, watchRefund, session.userId]);

  async function cancelBooking() {
    if (!booking) return;
    setCancelling(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiFetch(booking.cashLive ? "/api/cash-live/fulfilment" : `/api/bookings/${booking.id}/cancel`, {
        method: "POST",
        ...(booking.cashLive ? {headers:{"Content-Type":"application/json"},
          body:JSON.stringify({bookingId:booking.id,action:"cancel"})} : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Cancel failed");
      // Merged, not replaced: the cancel answer is the bare order, without the
      // General's details or derived fields, and polling stops once it is
      // cancelled, so nothing would fill them back in.
      if (booking.cashLive) {
        if (data.status !== "CANCELLED") throw new Error("Cancellation could not be verified. Check the latest status.");
        setBooking(b => b?.id === booking.id ? {...b,status:"CANCELLED",merchantStatus:"CANCELLED",driver:null,otpCode:null} : b);
        setActionNotice("Order cancelled before pickup. No cash was collected.");
      } else {
        setBooking((b) => (b ? { ...b, ...data.booking } : data.booking));
        if (typeof data.message === "string") setActionNotice(data.message);
      }
    } catch (e) {
      setActionError({ at: "cancel", message: e instanceof Error ? e.message : "Cancel failed" });
    } finally {
      setCancelling(false);
    }
  }

  /**
   * The customer confirms they have their collection order. This was only on
   * /orders, so a customer on this page -- the one the "ready to collect"
   * notification opens -- had no way to finish the order, and the store's
   * money stayed unpayable until they found it.
   */
  const [collecting, setCollecting] = useState(false);
  async function confirmCollected() {
    if (!booking) return;
    setCollecting(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiFetch("/api/agent/collected", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId: booking.id, confirmed: true }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Collection could not be confirmed");
      setBooking((b) => (b ? { ...b, status: "COMPLETED" } : b));
    } catch (e) {
      setActionError({ at: "collected", message: e instanceof Error ? e.message : "Collection could not be confirmed" });
    } finally {
      setCollecting(false);
    }
  }

  async function resendOtp(stage: "delivery" | "pickup" = "delivery") {
    if (!booking) return;
    setOtpBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiFetch(`/api/bookings/${booking.id}/otp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session.userId ? { "X-Nowww-User-Id": session.userId } : {}),
        },
        body: JSON.stringify({ action: "resend", stage }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Resend failed");
      if(data.pickupCode)setBooking(b=>b?{...b,pickupCode:data.pickupCode}:b);
      if (data.otpCode) {
        setBooking((b) =>
          b ? { ...b, otpCode: data.otpCode, otpVerified: false } : b,
        );
      }
    } catch (e) {
      setActionError({ at: stage, message: e instanceof Error ? e.message : "Resend failed" });
    } finally {
      setOtpBusy(false);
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
  const isPassengerRide = booking?.type === "RIDE";
  const requestPhase = isPassengerRide && booking?.id === id
    ? rideRequestPhase({ status: booking.status, serverPhase: booking.rideRequestPhase, offline })
    : null;
  function retainRouteForFare() {
    if (!session.userId || !pickup?.address || !dropoff?.address ||
      typeof pickup.lat !== "number" || typeof pickup.lng !== "number" ||
      typeof dropoff.lat !== "number" || typeof dropoff.lng !== "number") return;
    try { sessionStorage.setItem(`nowww-new-fare-${session.userId}`, JSON.stringify({
      from: pickup, to: dropoff, product: booking?.aiAgentLog?.productId,
      savedAt: Date.now(),
    })); } catch { /* A rider can still re-enter their route. */ }
  }
  const assignedRide=isPassengerRide && booking?.status==="ASSIGNED" && booking.id===id;
  const pickupSnapshot=usePickupTracking(assignedRide?id:null,session.userId??null);
  const isCollection = booking?.fulfillment === "collection";
  const steps = isCollection ? COLLECTION_TIMELINE : isPassengerRide ? PASSENGER_TIMELINE : TIMELINE;
  const step = booking ? timelineIndex(booking.status, steps) : 0;
  // The same states the cancel route accepts. Offering the button later only
  // led to "Contact support for a trip or handover already in progress".
  // Once the store has started on it, or a General has taken it, cancelling
  // goes through support (the server refuses it here): no button that can
  // only fail.
  const storeStarted = Boolean(booking?.vendorId) &&
    (booking?.merchantStatus === "PREPARING" || booking?.merchantStatus === "READY" || booking?.status === "ASSIGNED");
  const canCancel = booking && !booking.cashRehearsal && ["PENDING", "ASSIGNED"].includes(booking.status) && (booking.cashLive || !storeStarted);
  const unpaid = !booking?.paymentStatus || booking.paymentStatus === "UNPAID" || booking.paymentStatus === "FAILED";
  // PENDING too: a payment that failed on the provider's page leaves the order
  // PENDING, and createPaystackCheckout reopens that same attempt's checkout and
  // reference rather than starting a second charge.
  const canPay = booking && !booking.cashLive && !ended &&
    (unpaid || booking.paymentStatus === "PENDING") && (!isPassengerRide || !offline);
  // The code completes a handover, so it is shown only once the order is paid
  // for: an unpaid order must not be handed over.
  // Nor on a collection, which the customer confirms themselves at the store:
  // there is no General to show it to.
  const cashNotice = booking?.cashWindowIssue ? cashPrepickupCopy[booking.cashWindowIssue] : undefined;
  const showOtp =
    booking?.otpCode &&
    (booking.paymentStatus === "PAID" || ((booking.cashRehearsal || (booking.cashLive && !offline)) && booking.status === "ARRIVED")) &&
    !isCollection &&
    (!booking.cashLive || (!offline && !cashNotice && !booking.cashHandoverHold && !booking.cashReturnState)) &&
    (!isPassengerRide || (!offline && booking.ridePickup === "near_pickup" && pickupFixIsCurrent(pickupSnapshot,booking.driver?.id))) &&
    !booking.otpVerified &&
    !ended;
  const isOutside = !isPassengerRide && booking?.status === "ARRIVED" && !booking.cashReturnState && !booking.cashHandoverHold && !isCollection;
  const paidThenCancelled = booking?.status === "CANCELLED" && (booking.paymentStatus === "PAID" || booking.paymentStatus === "REFUNDED");

  return (
    <AppShell>
      <div id="main-content" className="container-app max-w-2xl py-6 sm:py-8">
        {assignedRide || requestPhase ? (
          <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h1 className="my-0 text-3xl">{trackingLabel("RIDE")}</h1>
            <Link href="/orders" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted hover:text-primary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Orders
            </Link>
          </header>
        ) : <h1 className="text-3xl my-5">{booking ? trackingLabel(booking.type) : "Your request"}</h1>}
        {offline && booking && requestPhase!=="offline" && (
          <p role="status" className="mb-3 text-sm text-danger">
            No connection. Showing what we last knew{updated ? ` at ${updated}` : ""}; this will update when you are back online.
          </p>
        )}
        {updated && booking && !assignedRide && !requestPhase && <p className="text-xs text-muted mb-5">Status last checked at {updated}. Location freshness is shown separately on the map.</p>}
        {!assignedRide&&!requestPhase&&<Link
          href="/orders"
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted transition hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Orders
        </Link>}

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

        {booking?.id===id && (
          <div className="space-y-5">
            {requestPhase && <RideRequestProgress phase={requestPhase} testMode={booking.aiAgentLog?.testMode===true}
              pickup={pickup?.address} destination={dropoff?.address}
              fare={Number.isFinite(booking.total)?formatZar(Number(booking.total)):undefined}
              paymentStatus={booking.paymentStatus} onRetry={retainRouteForFare} />}
            {assignedRide&&<PickupBrief id={booking.id} driver={booking.driver} pickup={pickup?.address}
              state={booking.ridePickup} snapshot={pickupSnapshot} offline={offline}
              fare={Number.isFinite(booking.total)?formatZar(Number(booking.total)):undefined}
              testMode={booking.aiAgentLog?.testMode===true} pin={showOtp?booking.otpCode??undefined:undefined}
              refreshing={otpBusy} refreshPin={()=>void resendOtp("delivery")}
              pinError={actionError?.at==="delivery"?actionError.message:undefined} />}
            {isOutside && (
              <div role="status" className="rounded-2xl border border-violet-400/40 bg-violet-500/15 px-4 py-3 text-sm text-foreground">
                <p className="font-semibold">General is outside</p>
                <p className="mt-1">
                  Your General marked arrival. Share your code only when
                  you meet them face-to-face.
                </p>
              </div>
            )}

            {!assignedRide && !requestPhase && <div>
              <div className="flex flex-wrap items-center gap-2">
                {cashNotice ? <span className="rounded-full border border-warning/40 px-2.5 py-1 text-xs font-semibold text-warning">Action needed</span>
                  : isCollection && booking.status === "ARRIVED" ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/20">
                    Ready for collection
                  </span>
                ) : (
                  <StatusBadge status={booking.status} />
                )}
                {booking.cashLive && !ended ? <span className="text-xs text-muted">Cash on delivery</span> : booking.paymentStatus && (
                  <StatusBadge status={booking.paymentStatus} />
                )}
                {booking.otpVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/20">
                    <ShieldCheck className="h-3 w-3" />
                    OTP verified
                  </span>
                )}
              </div>
              <p className="mt-2 text-xl font-semibold tracking-tight">
                {booking.cashReturnState ? (booking.cashReturnState==="CLOSED" ? "Order closed after return to the store." : "The delivery could not be completed. The order is being returned to the store.") : booking.cashHandoverHold ? "Handover paused while Ops checks the counted cash." : cashNotice ? cashNotice.title : booking.cashLive && !ended ?
                  booking.status === "ARRIVED" ? "Your General has arrived for handover." :
                  booking.status === "IN_PROGRESS" ? "Your groceries are on the way." :
                  booking.status === "ASSIGNED" ? "A General accepted your delivery." :
                  booking.merchantStatus === "READY" ? "Packed and ready for a General." :
                  booking.merchantStatus === "PREPARING" ? "The store is preparing your groceries." :
                  "Waiting for the store to confirm your order." : customerOrderLine(booking)}
              </p>
              <p className="mt-1 font-mono text-xs text-muted">{booking.id}</p>
              <p className="mt-2 text-sm text-muted">
                <Money amount={Number(booking.total)} size="sm" /> ·{" "}
                {formatRelative(booking.createdAt)}
              </p>
            </div>}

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

            {booking.cashReturnState && <p role="status" className="card-surface p-4 text-sm">
              {booking.cashReturnState==="CLOSED" ? "Returned to the store. The order is closed and no cash was collected." :
               booking.cashReturnState==="RECEIVED" ? "The store received the order. Ops is checking the return. Do not pay for this order." :
               "The delivery is being returned to the store. Do not give the General cash or a handover PIN for this order."}
            </p>}
            {booking.cashHandoverHold && !booking.cashReturnState && !ended &&
              <p role="status" className="card-surface p-4 text-sm">Ops is checking a cash discrepancy. Do not pay or share your handover PIN.</p>}
            {cashNotice && !ended && !booking.cashReturnState && !booking.cashHandoverHold && (
              <div className="card-surface space-y-2 border border-warning/40 p-4 text-sm" role="status">
                <p>{cashNotice.customer}</p>
                {canCancel && !offline && <Button variant="outline" className="min-h-11 w-full" disabled={cancelling}
                  onClick={() => void cancelBooking()}>{cancelling ? "Cancelling…" : "Cancel unpaid order"}</Button>}
                <Link className="inline-flex min-h-11 items-center text-primary underline" href="/support">Get help with this order</Link>
              </div>
            )}
            {booking.cashLive && !cashNotice && !booking.cashReturnState && !booking.cashHandoverHold && !ended && <p className="card-surface p-4 text-sm" role="status">
              Cash due on delivery: {formatZar(booking.total)}. Nothing has been collected.
            </p>}
            {booking.cashLive && booking.paymentStatus === "REFUNDED" &&
              <p className="card-surface p-4 text-sm" role="status">Ops recorded the cash refund. It was not sent to a bank or card.</p>}
            {booking.cashLive && booking.status === "COMPLETED" && booking.paymentStatus === "PAID" &&
              <p className="card-surface p-4 text-sm" role="status">The General recorded your cash payment.</p>}
            {booking.cashRehearsal && <p className="card-surface p-4 text-sm" role="status">{booking.paymentStatus === "PAID" ? "Test cash handover complete. No real money collected." : "Cash due at delivery · test only."}</p>}

            {showOtp && !assignedRide && (
              <div className="card-surface border border-primary/25 bg-primary/5 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                      {isPassengerRide ? "Ride pickup PIN" : "Handover OTP"}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {isPassengerRide ? "Match the car and General first, then show this PIN in person. Never share it by chat." : booking.cashRehearsal ? "For this test, show the PIN only at the cash handover." : booking.cashLive ? "Share this PIN only with your assigned General in person, when handing over the exact cash." : "Show this code to your General when they arrive. Never share it in chat with strangers."}
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
                </div>
                <div className="mt-4 flex items-center gap-3">
                  <p className="font-mono text-4xl font-bold tracking-[0.35em] text-foreground">
                    {booking.otpCode}
                  </p>
                  {!isPassengerRide && <button
                    type="button"
                    onClick={() => void copyOtp()}
                    className="rounded-full border border-foreground/10 p-2 text-muted transition hover:text-foreground"
                    aria-label="Copy OTP"
                  >
                    <Copy className="h-4 w-4" />
                  </button>}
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
            {!cashNotice && booking.vendorId && booking.status === "PENDING" && (booking.paymentStatus === "PAID" || booking.cashLive) && <div className="card-surface p-5"><h2>Merchant preparation</h2><p>{booking.merchantStatus==="PREPARING"?"Preparing your order":booking.merchantStatus==="READY"?(isCollection?"Ready to collect":"Ready for the General to collect"):"Awaiting merchant acceptance"}</p></div>}{booking.type==="DELIVERY"&&!booking.vendorId&&booking.pickupCode&&<div className="card-surface p-5"><h2>Sender pickup code</h2><p className="font-mono text-2xl">{booking.pickupCode}</p><p>Share with the General only when the parcel is collected. The recipient uses the separate handover code.</p><button className="text-link" onClick={()=>void resendOtp("pickup")}>Refresh pickup code</button>{actionError?.at==="pickup"&&<p role="alert" className="mt-2 text-sm text-danger">{actionError.message}</p>}</div>}
{/* Trip status timeline */}
            {!cashNotice && !requestPhase && <div className="card-surface p-5">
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
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <h2 className="font-semibold">{isPassengerRide?"Ride milestones":"Order milestones"}</h2>
                      <span className="text-muted">{step+1} of {steps.length}</span>
                    </div>
                    <JourneyMeter value={step+1} max={steps.length} label={isPassengerRide?"Ride milestones":"Order milestones"}/>
                  </div>
                  <ol className="space-y-4">
                  {steps.map((t, i) => {
                    const done = i <= step;
                    const active = i === step;
                    return (
                      <li key={t.key} className="journey-stage flex gap-3" aria-current={active ? "step" : undefined}>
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
                </div>
              )}
            </div>}

            {isCollection && booking.status === "ARRIVED" && booking.paymentStatus === "PAID" && (
              <div className="card-surface p-5">
                <Button className="w-full" disabled={collecting} onClick={() => void confirmCollected()}>
                  {collecting ? <Loader2 className="h-4 w-4 animate-spin" /> : null} I have collected my order
                </Button>
                <p className="mt-2 text-xs text-muted">Tap this once the store has handed it to you.</p>
                {actionError?.at === "collected" && <p role="alert" className="mt-2 text-sm text-danger">{actionError.message}</p>}
              </div>
            )}

            {/* No trip to show for a collection: the customer goes to the store. */}
            {!cashNotice && !isCollection && !requestPhase && <LiveMap
              bookingId={booking.id}
              live={!ended}
              trackingSnapshot={assignedRide?(offline?{kind:"offline"}:pickupSnapshot):undefined}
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

            {!requestPhase && <div className="card-surface space-y-3 p-5 text-sm">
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
                  You collect this order from the store. No General is involved.
                </p>
              ) : assignedRide ? null : booking.driver ? (
                <div className="border-t border-foreground/10 pt-3">
                  {/* No call button here: the order API returns the General's name
                      and deliberately not their number, so one could only ever
                      render disabled. Messaging is the channel, just below. */}
                  <p className="font-medium">
                    {booking.driver.user?.name ?? "General"}
                  </p>
                  <p className="text-xs text-muted">
                    {booking.driver.vehicle}
                    {isOutside ? " · Outside now" : ""}
                  </p>
                  <p className="text-xs text-muted">Your General: {GENERAL_MEANS}.</p>
                </div>
              ) : (
                <p className="border-t border-foreground/10 pt-3 text-muted">
                  No General has been assigned yet. A General is {GENERAL_MEANS}.
                </p>
              )}
              {/* Messaging keeps the conversation on NOWWW, where support and the
                  audit trail can see it. */}
              <div className="flex flex-wrap gap-2 border-t border-foreground/10 pt-3">
                {booking.driver && !assignedRide ? (
                  <ChatOpenButton bookingId={booking.id} kind="CUSTOMER_DRIVER" label="Message General" />
                ) : null}
                {booking.vendorId ? (
                  <ChatOpenButton bookingId={booking.id} kind="CUSTOMER_MERCHANT" label="Message store" />
                ) : null}
              </div>
            </div>}

            {canPay && (
              <>
                {/* Before the payment button, not inside it: someone should see
                    what they are about to be charged, not discover a discount on
                    a provider's page. */}
                {/* The page already polls every few seconds, so the panel does
                    not need to reach back into it. Not on a PENDING attempt:
                    credit is refused once a checkout is open, since it would
                    change the amount that checkout was opened for. */}
                {unpaid && !booking.cashRehearsal && <CreditPanel bookingId={booking.id} />}
                <CheckoutButton bookingId={booking.id} />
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

            {!cashNotice && canCancel && !((isPassengerRide || booking.cashLive) && offline) ? (
              <Button
                variant="outline"
                className="w-full"
                disabled={cancelling}
                onClick={() => void cancelBooking()}
              >
                {cancelling ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                {isPassengerRide ? "Cancel ride" : "Cancel booking"}
              </Button>
            ) : !cashNotice && !requestPhase && !assignedRide && (
              <p className="text-sm">
                <Link className="text-primary underline" href="/support">{isPassengerRide ? "Need help with this ride?" : "Problem with this order? Contact support"}</Link>
              </p>
            )}
          </div>
        )}
        {!requestPhase && !assignedRide && <p className="text-sm text-muted mt-8">{isPassengerRide ? "Contact NOWWW support for help with this ride." : "Need help? Keep your request reference when contacting your merchant or assigned General."} <Link className="text-primary underline" href="/orders">Return to your orders</Link>.</p>}
      </div>
    </AppShell>
  );
}
