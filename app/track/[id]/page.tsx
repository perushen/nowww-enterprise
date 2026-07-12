"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Loader2, ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { LiveMap } from "@/components/map/live-map";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { Button } from "@/components/ui/button";
import { asPlace, formatZar, formatRelative } from "@/lib/utils";

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  createdAt: string;
  pickup?: unknown;
  dropoff?: unknown;
  driver?: {
    vehicle?: string;
    user?: { name?: string };
    currentLat?: number | null;
    currentLng?: number | null;
  } | null;
};

export default function TrackPage() {
  const params = useParams();
  const id = String(params.id || "");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(`/api/bookings/${id}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Not found");
        if (!cancelled) setBooking(data.booking);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    const t = setInterval(() => void load(), 8000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [id]);

  const pickup = asPlace(booking?.pickup);
  const dropoff = asPlace(booking?.dropoff);

  return (
    <AppShell>
      <div className="mx-auto max-w-lg px-4 py-8 sm:px-6">
        <Link
          href="/orders"
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Orders
        </Link>

        {loading && (
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        )}

        {error && (
          <div className="card-surface p-6 text-center text-sm text-red-400">
            {error}
            <div className="mt-4">
              <Link href="/orders">
                <Button variant="outline">Back to orders</Button>
              </Link>
            </div>
          </div>
        )}

        {booking && (
          <div className="space-y-5">
            <div>
              <p className="font-mono text-xs text-gray-500">{booking.id}</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight">
                Track {booking.type}
              </h1>
              <p className="mt-1 text-gray-400">
                {booking.status.replaceAll("_", " ")} ·{" "}
                {booking.paymentStatus ?? "UNPAID"} ·{" "}
                {formatZar(Number(booking.total))}
              </p>
              <p className="mt-1 text-xs text-gray-600">
                Created {formatRelative(booking.createdAt)}
              </p>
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
              height={300}
            />

            <div className="card-surface space-y-2 p-5 text-sm">
              <p>
                <span className="text-gray-500">From </span>
                {pickup?.address ?? "—"}
              </p>
              <p>
                <span className="text-gray-500">To </span>
                {dropoff?.address ?? "—"}
              </p>
              {booking.driver && (
                <p>
                  <span className="text-gray-500">Driver </span>
                  {booking.driver.user?.name ?? "Assigned"} ·{" "}
                  {booking.driver.vehicle}
                </p>
              )}
            </div>

            {(!booking.paymentStatus ||
              booking.paymentStatus === "UNPAID" ||
              booking.paymentStatus === "FAILED") && (
              <CheckoutButton bookingId={booking.id} label="Pay & continue" />
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
