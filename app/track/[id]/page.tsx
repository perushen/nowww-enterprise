"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  ArrowLeft,
  MapPin,
  Phone,
  Check,
  Circle,
  ShieldCheck,
  Copy,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { LiveMap } from "@/components/map/live-map";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Money } from "@/components/ui/money";
import { asPlace, formatRelative } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/store";

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  createdAt: string;
  pickup?: unknown;
  dropoff?: unknown;
  otpCode?: string | null;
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
  { key: "ASSIGNED", label: "Captain assigned" },
  { key: "IN_PROGRESS", label: "Trip / delivery in progress" },
  { key: "ARRIVED", label: "Outside — handover OTP" },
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
  const [outsideBanner, setOutsideBanner] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(`/api/bookings/${id}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Not found");
        if (!cancelled) {
          const b = data.booking as Booking;
          setBooking((prev) => {
            if (
              prev &&
              prev.status !== "ARRIVED" &&
              b.status === "ARRIVED"
            ) {
              setOutsideBanner(true);
              if (
                typeof window !== "undefined" &&
                "Notification" in window &&
                Notification.permission === "granted"
              ) {
                try {
                  new Notification("Outside — share your OTP", {
                    body: b.otpCode
                      ? `Captain arrived. Code ${b.otpCode}`
                      : "Your captain is outside.",
                    tag: `arrived-${b.id}`,
                  });
                } catch {
                  /* ignore */
                }
              }
            }
            return b;
          });
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed");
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
      const res = await fetch(`/api/bookings/${booking.id}/cancel`, {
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

  async function resendOtp() {
    if (!booking) return;
    setOtpBusy(true);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/otp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session.userId ? { "X-Nowww-User-Id": session.userId } : {}),
        },
        body: JSON.stringify({ action: "resend" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Resend failed");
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
      <div className="container-app max-w-lg py-6 sm:py-8">
        <Link
          href="/orders"
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-zinc-500 transition hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Orders
        </Link>

        {loading && (
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        )}

        {error && !booking && (
          <div className="card-surface p-6 text-center text-sm text-red-400">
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
                <p className="font-semibold">Captain / order is outside</p>
                <p className="mt-1 text-violet-200/80">
                  Live tracking shows them at your pin. Share your OTP only when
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
              <p className="mt-1 font-mono text-xs text-zinc-600">{booking.id}</p>
              <p className="mt-2 text-sm text-zinc-500">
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
                    <p className="mt-1 text-sm text-zinc-400">
                      Show this code to your captain when they arrive — never
                      share in chat with strangers.
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
                </div>
                <div className="mt-4 flex items-center gap-3">
                  <p className="font-mono text-4xl font-bold tracking-[0.35em] text-white">
                    {booking.otpCode}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyOtp()}
                    className="rounded-full border border-white/10 p-2 text-zinc-400 transition hover:text-white"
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

            {/* Uber-style status timeline */}
            <div className="card-surface p-5">
              {booking.status === "CANCELLED" ? (
                <p className="text-sm text-red-300">This booking was cancelled.</p>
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
                                active ? "text-primary" : "text-zinc-500",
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
                              done ? "text-white" : "text-zinc-600",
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
                  <span className="text-zinc-500">From </span>
                  {pickup?.address ?? "—"}
                </span>
              </p>
              <p className="flex gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>
                  <span className="text-zinc-500">To </span>
                  {dropoff?.address ?? "—"}
                </span>
              </p>
              {booking.driver ? (
                <div className="flex items-center justify-between border-t border-white/10 pt-3">
                  <div>
                    <p className="font-medium">
                      {booking.driver.user?.name ?? "Captain"}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {booking.driver.vehicle}
                      {isOutside ? " · Outside now" : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-primary"
                    aria-label="Call captain"
                  >
                    <Phone className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <p className="border-t border-white/10 pt-3 text-zinc-500">
                  Matching a captain…
                </p>
              )}
            </div>

            {(!booking.paymentStatus ||
              booking.paymentStatus === "UNPAID" ||
              booking.paymentStatus === "FAILED") && (
              <CheckoutButton bookingId={booking.id} />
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
      </div>
    </AppShell>
  );
}
