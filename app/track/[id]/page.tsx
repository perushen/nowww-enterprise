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

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  createdAt: string;
  pickup?: unknown;
  dropoff?: unknown;
  otpCode?: string | null; pickupCode?:string|null; vendorId?:string|null; merchantStatus?:string;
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
  { key: "ASSIGNED", label: "General assigned" },
  { key: "IN_PROGRESS", label: "Trip / delivery in progress" },
  { key: "ARRIVED", label: "Outside - handover OTP" },
  { key: "COMPLETED", label: "Completed" },
] as const;

function timelineIndex(status: string) {
  if (status === "CANCELLED") return -1;
  const i = TIMELINE.findIndex((t) => t.key === status);
  return i >= 0 ? i : 0;
}

export default function TrackPage() {
  const params = useParams();
  const router = useRouter();
  const session = useSession();
  const id = String(params.id || "");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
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

  useEffect(() => {
    if (!id) return;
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
          setBooking(b); setError(null); setUpdated(new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}));
        }
      } catch {
        if (!cancelled) {
          setBooking(null); setError("This request is unavailable. Sign in with the account that placed it, or try again later.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    const t = setInterval(() => void load(), 4000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [id]);

  async function cancelBooking() {
    if (!booking) return;
    setCancelling(true);
    try {
      const res = await apiFetch(`/api/bookings/${booking.id}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Cancel failed");
      setBooking(data.booking);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cancel failed");
    } finally {
      setCancelling(false);
    }
  }

  async function resendOtp(stage = "delivery") {
    if (!booking) return;
    setOtpBusy(true);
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
      setError(e instanceof Error ? e.message : "Resend failed");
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
  const step = booking ? timelineIndex(booking.status) : 0;
  const canCancel =
    booking && !["COMPLETED", "CANCELLED"].includes(booking.status);
  const showOtp =
    booking?.otpCode &&
    !booking.otpVerified &&
    !["COMPLETED", "CANCELLED"].includes(booking.status);
  const isOutside = booking?.status === "ARRIVED";

  return (
    <AppShell>
      <div id="main-content" className="container-app max-w-2xl py-6 sm:py-8">
        <h1 className="text-3xl my-5">Your request</h1>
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
            {(isOutside || outsideBanner) && (
              <div className="rounded-2xl border border-violet-400/40 bg-violet-500/15 px-4 py-3 text-sm text-violet-100">
                <p className="font-semibold">General is outside</p>
                <p className="mt-1 text-violet-200/80">
                  Your General marked arrival. Share your code only when
                  you meet them face-to-face.
                </p>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={booking.status} />
                {booking.paymentStatus && (
                  <StatusBadge status={booking.paymentStatus} />
                )}
                {booking.otpVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/20">
                    <ShieldCheck className="h-3 w-3" />
                    OTP verified
                  </span>
                )}
              </div>
              <h1 className="mt-2 text-3xl font-bold tracking-tight">
                Track {booking.type}
              </h1>
              <p className="mt-1 font-mono text-xs text-muted">{booking.id}</p>
              <p className="mt-2 text-sm text-muted">
                <Money amount={Number(booking.total)} size="sm" /> ·{" "}
                {formatRelative(booking.createdAt)}
              </p>
            </div>

            {showOtp && (
              <div className="card-surface border border-primary/25 bg-primary/5 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                      Handover OTP
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      Show this code to your General when they arrive - never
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
              </div>
            )}

            {booking.vendorId && <div className="card-surface p-5"><h2>Merchant preparation</h2><p>{booking.merchantStatus==="PENDING"?"Awaiting merchant acceptance":booking.merchantStatus==="PREPARING"?"Preparing your order":booking.merchantStatus==="READY"?"Ready for the General to collect":"Awaiting payment"}</p></div>}{booking.type==="DELIVERY"&&!booking.vendorId&&booking.pickupCode&&<div className="card-surface p-5"><h2>Sender pickup code</h2><p className="font-mono text-2xl">{booking.pickupCode}</p><p>Share with the General only when the parcel is collected. The recipient uses the separate handover code.</p><button className="text-link" onClick={()=>void resendOtp("pickup")}>Refresh pickup code</button></div>}
{/* Trip status timeline */}
            <div className="card-surface p-5">
              {booking.status === "CANCELLED" ? (
                <p className="text-sm text-danger">This booking was cancelled.</p>
              ) : (
                <ol className="space-y-4">
                  {TIMELINE.map((t, i) => {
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

            <LiveMap
              bookingId={booking.id}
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
            />

            <div className="card-surface space-y-3 p-5 text-sm">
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
              {booking.driver ? (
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
                {booking.driver ? (
                  <ChatOpenButton bookingId={booking.id} kind="CUSTOMER_DRIVER" label="Message General" />
                ) : null}
                {booking.vendorId ? (
                  <ChatOpenButton bookingId={booking.id} kind="CUSTOMER_MERCHANT" label="Message store" />
                ) : null}
              </div>
            </div>

            {canCancel && (!booking.paymentStatus ||
              booking.paymentStatus === "UNPAID" ||
              booking.paymentStatus === "FAILED") && (
              <>
                {/* Before the payment button, not inside it: someone should see
                    what they are about to be charged, not discover a discount on
                    a provider's page. */}
                {/* The page already polls every few seconds, so the panel does
                    not need to reach back into it. */}
                <CreditPanel bookingId={booking.id} />
                <CheckoutButton bookingId={booking.id} />
              </>
            )}

            {canCancel && (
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
            )}
          </div>
        )}
        <p className="text-sm text-muted mt-8">Need help? Keep your request reference when contacting your merchant or assigned General. <Link className="text-primary underline" href="/orders">Return to your orders</Link>.</p>
      </div>
    </AppShell>
  );
}
