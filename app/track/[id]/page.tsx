"use client";

import { useEffect, useRef, useState } from "react";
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
import { EMERGENCY_LINE } from "@/lib/safety-notice";
import { customerOrderLine } from "@/lib/customer-order-status";
import { JourneyRating } from "@/components/ride/journey-rating";
import { PartialFulfilmentReview } from "@/components/merchant/partial-review";
import { CustomerSubstitutionReview } from "@/components/merchant/substitution-review";
import { ParcelIssuePanel } from "@/components/ride/parcel-issue-panel";
import { paymentRefundCopy } from "@/lib/payment-refund-copy";

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  paymentProvider?: string | null;
  createdAt: string;
  pickup?: unknown;
  dropoff?: unknown;
  otpCode?: string | null; pickupCode?:string|null; vendorId?:string|null; merchantStatus?:string;
  /** The store, and its address line, for a customer collecting. */
  vendor?: { businessName: string } | null; storeAddress?: string | null;
  fulfillment?: string | null;
  /** Derived by the server: paid, the store has not started, and its window has passed. */
  merchantOverdue?: boolean;
  dispatch?:{searching:boolean;exhausted:boolean;waitingSeconds:number|null;maxSeconds:number};
  aiAgentLog?:{route?:{geometry?:{coordinates:[number,number][]}}};
  otpVerified?: boolean;
  pickupVerified?:boolean;
  driver?: {
    vehicle?: string;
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
const COLLECTION_TIMELINE = [
  { key: "PENDING", label: "Order received" },
  { key: "IN_PROGRESS", label: "The store is preparing your order" },
  { key: "ARRIVED", label: "Ready to collect" },
  { key: "COMPLETED", label: "Collected" },
] as const;
const RIDE_TIMELINE=[{key:"PENDING",label:"Request received"},{key:"ASSIGNED",label:"General assigned"},{key:"IN_PROGRESS",label:"On your way"},{key:"ARRIVED",label:"At your destination"},{key:"COMPLETED",label:"Ride complete"}] as const;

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

function TrackPageContent() {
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
  const [cancelling, setCancelling] = useState(false);
  const [cancelPolicy,setCancelPolicy]=useState<{eligible:boolean;confirmation:string;reason:string|null}|null>(null);
  const [otpBusy, setOtpBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const lastStatus = useRef("");
  const [updated, setUpdated] = useState("");
  /**
   * True while polls are failing to reach the server at all. The last booking
   * stays on screen: this page is open at the door, with the handover code on
   * it, which is exactly where signal drops -- and a dropped poll used to wipe
   * the whole order and tell the customer to sign in with another account.
   */
  const [offline, setOffline] = useState(false);
  const [outsideBanner, setOutsideBanner] = useState(false);
  const ended = booking ? ["COMPLETED", "CANCELLED"].includes(booking.status) : false;

  useEffect(() => {
    // A completed or cancelled order has nothing left to change, so it is not
    // asked about every four seconds for as long as the tab stays open.
    if (!id || ended) return;
    let cancelled = false;

    async function load() {
      let res: Response;
      try {
        res = await apiFetch(`/api/bookings/${id}`, { cache: "no-store" });
      } catch {
        // No answer at all. Keep what the customer already has; say it is stale.
        if (!cancelled) { setOffline(true); setLoading(false); }
        return;
      }
      if (!cancelled) setOffline(false);
      try {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Not found");
        if (!cancelled) {
          const b = data.booking as Booking;
          if (lastStatus.current && lastStatus.current !== "ARRIVED" && b.status === "ARRIVED") setOutsideBanner(true);
          lastStatus.current = b.status;
          setBooking(b); setError(null); setUpdated(new Date().toLocaleTimeString("en-ZA", {hour:"2-digit",minute:"2-digit"}));
        }
      } catch {
        if (!cancelled) {
          setBooking(null); setError("This request is unavailable. Sign in with the account that placed it, or try again later.");
        }
      } finally {
        if (!cancelled) setLoading(false);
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
  }, [id, ended]);

  async function cancelBooking() {
    if (!booking) return;
    setCancelling(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await apiFetch(`/api/bookings/${booking.id}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Cancel failed");
      // Merged, not replaced: the cancel answer is the bare order, without the
      // General's details or derived fields, and polling stops once it is
      // cancelled, so nothing would fill them back in.
      setBooking((b) => (b ? { ...b, ...data.booking } : data.booking));
      if (typeof data.message === "string") setActionNotice(data.message);
    } catch (e) {
      setActionError({ at: "cancel", message: e instanceof Error ? e.message : "Cancel failed" });
    } finally {
      setCancelling(false);
    }
  }

  async function reviewCancellation(){
    if(!booking||cancelling)return;
    setCancelling(true);setActionError(null);
    try{
      const response=await apiFetch(`/api/bookings/${booking.id}/cancel`,{cache:"no-store"});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Cancellation policy is unavailable. Please retry.");
      setCancelPolicy(data.policy);
    }catch(e){setActionError({at:"cancel",message:e instanceof Error?e.message:"Cancellation policy is unavailable."});}
    finally{setCancelling(false);}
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
  const isCollection = booking?.fulfillment === "collection";
  const steps = isCollection ? COLLECTION_TIMELINE : booking?.type==="RIDE"?RIDE_TIMELINE:TIMELINE;
  const step = booking ? timelineIndex(booking.status, steps) : 0;
  // The same states the cancel route accepts. Offering the button later only
  // led to "Contact support for a trip or handover already in progress".
  // Once the store has started on it, or a General has taken it, cancelling
  // goes through support (the server refuses it here): no button that can
  // only fail.
  const storeStarted = Boolean(booking?.vendorId) &&
    (booking?.merchantStatus === "PREPARING" || booking?.merchantStatus === "READY" || booking?.status === "ASSIGNED");
  const canCancel = booking && ["PENDING", "ASSIGNED"].includes(booking.status) && !storeStarted;
  const unpaid = !booking?.paymentStatus || booking.paymentStatus === "UNPAID" || booking.paymentStatus === "FAILED";
  // PENDING too: a payment that failed on the provider's page leaves the order
  // PENDING, and createPaystackCheckout reopens that same attempt's checkout and
  // reference rather than starting a second charge.
  const canPay = booking && !ended && (unpaid || booking.paymentStatus === "PENDING");
  // The code completes a handover, so it is shown only once the order is paid
  // for: an unpaid order must not be handed over.
  // Store staff verify a collection code; a General verifies delivery/ride codes.
  const showOtp =
    booking?.otpCode &&
    booking.paymentStatus === "PAID" &&
    !booking.otpVerified &&
    !(booking.type==="RIDE"&&booking.pickupVerified) &&
    !ended;
  const isOutside = booking?.status === "ARRIVED" && !isCollection && booking.type!=="RIDE";
  const paidThenCancelled = booking?.status === "CANCELLED" && (booking.paymentStatus === "PAID" || booking.paymentStatus === "REFUNDED");
  const refundCopy = paymentRefundCopy(booking?.paymentProvider, booking?.paymentStatus);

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
            {!isCollection && booking.type!=="RIDE" && (isOutside || outsideBanner) && (
              <div className="rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-foreground">
                <p className="font-semibold">General is outside</p>
                <p className="mt-1 text-muted">
                  Your General marked arrival. Share your code only when
                  you meet them face-to-face.
                </p>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center gap-2">
                {isCollection && booking.status === "ARRIVED" ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 [[data-theme=dark]_&]:text-emerald-300 ring-1 ring-emerald-500/20">
                    Ready for collection
                  </span>
                ) : (
                  <StatusBadge status={booking.status} />
                )}
                {booking.paymentStatus && (
                  <StatusBadge status={booking.paymentStatus} />
                )}
                {booking.otpVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 [[data-theme=dark]_&]:text-emerald-300 ring-1 ring-emerald-500/20">
                    <ShieldCheck className="h-3 w-3" />
                    OTP verified
                  </span>
                )}
              </div>
              <p className="mt-2 text-xl font-semibold tracking-tight">
                {customerOrderLine(booking)}
              </p>
              <p className="mt-1 font-mono text-xs text-muted">{booking.id}</p>
              <p className="mt-2 text-sm text-muted">
                <Money amount={Number(booking.total)} size="sm" /> ·{" "}
                {formatRelative(booking.createdAt)}
              </p>
              {booking.paymentProvider === "x402" && <p role="status" className="mt-2 text-sm text-muted">Test crypto payment — no real money.</p>}
            </div>

            {booking.merchantOverdue && !ended && (
              <div className="card-surface border border-amber-400/30 p-4 text-sm">
                The store is taking longer than usual. We&apos;ve asked them and
                are following up. {booking.paymentProvider === "x402"
                  ? "You can cancel while it hasn't started. A separate test-token refund needs review."
                  : "You can cancel for a refund while it hasn't started."}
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
                      {isCollection?"Collection code":booking.type==="RIDE"?"Passenger pickup code":"Handover OTP"}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {isCollection?"Share this code with store staff only when they hand over your order.":booking.type==="RIDE"?"Check your General and vehicle before sharing this code at pickup.":"Share this code face to face only when you receive your delivery."} Never share it with strangers in chat.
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
            {booking.vendorId && booking.status === "PENDING" && booking.paymentStatus === "PAID" && <div className="card-surface p-5"><h2>Merchant preparation</h2><p>{booking.merchantStatus==="PREPARING"?"Preparing your order":booking.merchantStatus==="READY"?(isCollection?"Ready to collect":"Ready for the General to collect"):"Awaiting merchant acceptance"}</p></div>}{booking.type==="DELIVERY"&&!booking.vendorId&&booking.pickupCode&&<div className="card-surface p-5"><h2>Sender pickup code</h2><p className="font-mono text-2xl">{booking.pickupCode}</p><p>Share with the General only when the parcel is collected. The recipient uses the separate handover code.</p><button className="text-link" onClick={()=>void resendOtp("pickup")}>Refresh pickup code</button>{actionError?.at==="pickup"&&<p role="alert" className="mt-2 text-sm text-danger">{actionError.message}</p>}</div>}
            {booking.dispatch?.searching&&<p role="status" className="card-surface p-5 text-sm">Searching for an available General. Assignment is confirmed when a General accepts. You have been waiting {booking.dispatch.waitingSeconds??0} seconds.</p>}
            {booking.dispatch?.exhausted&&<div role="status" className="card-surface p-5 text-sm"><p>No General accepted within the search window. No driver is assigned.</p><Link className="text-link" href={`/support?bookingId=${encodeURIComponent(booking.id)}&category=NO_DRIVER`}>Get help with this request</Link></div>}
            {booking.vendorId&&!ended&&booking.paymentStatus==="PAID"&&<><CustomerSubstitutionReview bookingId={booking.id}/><PartialFulfilmentReview bookingId={booking.id}/></>}
            {booking.type==="DELIVERY"&&!booking.vendorId&&!ended&&booking.paymentStatus==="PAID"&&<ParcelIssuePanel bookingId={booking.id} status={booking.status} pickupVerified={Boolean(booking.pickupVerified)} otpVerified={Boolean(booking.otpVerified)}/>}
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
                        {refundCopy.title}
                      </p>
                      <p className="mt-1 text-muted">
                        {refundCopy.body}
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

            {isCollection && booking.status === "ARRIVED" && booking.paymentStatus === "PAID" && (
              <div className="card-surface p-5">
                <h2 className="text-xl">Collect at the store</h2>
                <p className="mt-2 text-sm text-muted">Show your collection code to authorized store staff only when they hand over your order. The store verifies the code to complete collection.</p>
              </div>
            )}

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
                      {pickup?.instructions&&<span className="block text-muted">{pickup.instructions}</span>}
                    </span>
                  </p>
                  <p className="flex gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      <span className="text-muted">To </span>
                      {dropoff?.address ?? "-"}
                      {dropoff?.instructions&&<span className="block text-muted">{dropoff.instructions}</span>}
                    </span>
                  </p>
                </>
              )}
              {isCollection ? (
                <p className="border-t border-foreground/10 pt-3 text-muted">
                  You collect this order from the store. No General is involved.
                </p>
              ) : booking.driver ? (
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
              {booking.type === "RIDE" && !ended && (
                <section aria-label="Ride safety and support" className="rounded-xl border border-border p-4 space-y-2">
                  <p className="font-semibold text-sm">Need help during your ride?</p>
                  <p className="text-sm text-muted">{EMERGENCY_LINE} NOWWW support is not an emergency dispatch service.</p>
                  <Link className="action-secondary inline-flex min-h-11 items-center" href={`/support?bookingId=${encodeURIComponent(booking.id)}&category=SAFETY`}>Report a ride safety concern</Link>
                </section>
              )}
              {/* Messaging keeps the conversation on NOWWW, where support and the
                  audit trail can see it. */}
              <div className="flex flex-wrap gap-2 border-t border-foreground/10 pt-3">
                {booking.driver ? (
                  <ChatOpenButton bookingId={booking.id} kind="CUSTOMER_DRIVER" label="Message General" />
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
                {unpaid && <CreditPanel bookingId={booking.id} />}
                <CheckoutButton bookingId={booking.id} />
              </>
            )}

            {booking.status === "COMPLETED" && (
              <p className="text-sm">
                <Link className="text-primary underline" href={`/receipt/${encodeURIComponent(booking.id)}`}>View your receipt</Link>
              </p>
            )}
            {booking.status==="COMPLETED"&&<JourneyRating bookingId={booking.id}/>}

            {actionError?.at === "cancel" && (
              <p role="alert" className="text-sm text-danger">{actionError.message}</p>
            )}

            {canCancel && cancelPolicy ? <div className="card-surface space-y-3 p-5 text-sm"><p>{cancelPolicy.eligible?cancelPolicy.confirmation:cancelPolicy.reason}</p>{cancelPolicy.eligible&&<Button disabled={cancelling} onClick={()=>void cancelBooking()}>{cancelling?"Cancelling…":"Confirm cancellation"}</Button>}<Button variant="outline" disabled={cancelling} onClick={()=>setCancelPolicy(null)}>Keep booking</Button></div> : canCancel ? (
              <Button
                variant="outline"
                className="w-full"
                disabled={cancelling}
                onClick={() => void reviewCancellation()}
              >
                {cancelling ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                Cancel booking
              </Button>
            ) : (
              <p className="text-sm">
                <Link className="text-primary underline" href={`/support?bookingId=${encodeURIComponent(booking.id)}`}>Problem with this order? Contact support</Link>
              </p>
            )}
          </div>
        )}
        <p className="text-sm text-muted mt-8">Need help? Keep your request reference when contacting your merchant or assigned General. <Link className="text-primary underline" href="/orders">Return to your orders</Link>.</p>
      </div>
    </AppShell>
  );
}

export default function TrackPage(){
 const userId=useSession(s=>s.userId);
 const role=useSession(s=>s.role);
 const params=useParams();
 // Remount private panels immediately when identity changes, including when
 // the previous booking was terminal and its polling had already stopped.
 return <TrackPageContent key={`${String(params.id||"")}:${userId}:${role}`}/>;
}
