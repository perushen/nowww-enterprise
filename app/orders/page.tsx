"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, Loader2, RefreshCw, CreditCard } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { formatRelative, formatZar, asPlace } from "@/lib/utils";

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  createdAt: string;
  pickup?: unknown;
  dropoff?: unknown;
  user?: { name: string; email: string };
};

const statusStyle: Record<string, string> = {
  PENDING: "bg-yellow-500/15 text-yellow-400",
  ASSIGNED: "bg-blue-500/15 text-blue-400",
  IN_PROGRESS: "bg-primary/15 text-primary",
  COMPLETED: "bg-emerald-500/15 text-emerald-400",
  CANCELLED: "bg-red-500/15 text-red-400",
};

const payStyle: Record<string, string> = {
  UNPAID: "text-yellow-400",
  PENDING: "text-blue-400",
  PAID: "text-primary",
  FAILED: "text-red-400",
  REFUNDED: "text-gray-400",
};

export default function OrdersPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings?take=40", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load");
      setBookings(data.bookings ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <div className="mb-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <ClipboardList className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight">Orders</h1>
              <p className="text-gray-400">Live bookings and payments.</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>

        {loading && (
          <div className="flex justify-center py-16 text-gray-500">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}

        {error && (
          <div className="card-surface p-6 text-center">
            <p className="text-sm text-red-400">{error}</p>
            <p className="mt-2 text-xs text-gray-500">
              Ensure Postgres is running (`npx prisma dev`) and try again.
            </p>
          </div>
        )}

        {!loading && !error && bookings.length === 0 && (
          <div className="card-surface p-10 text-center">
            <p className="text-gray-400">No orders yet.</p>
            <div className="mt-4 flex justify-center gap-3">
              <Link href="/ride">
                <Button>Book a ride</Button>
              </Link>
              <Link href="/order">
                <Button variant="outline">Universal order</Button>
              </Link>
            </div>
          </div>
        )}

        <ul className="space-y-3">
          {bookings.map((b) => {
            const pickup = asPlace(b.pickup);
            const dropoff = asPlace(b.dropoff);
            const unpaid =
              !b.paymentStatus ||
              b.paymentStatus === "UNPAID" ||
              b.paymentStatus === "FAILED";

            return (
              <li key={b.id} className="card-surface p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-gray-500">
                      {b.id.slice(0, 14)}…
                    </p>
                    <p className="mt-1 text-lg font-semibold">{b.type}</p>
                    <p className="mt-1 text-sm text-gray-400">
                      {pickup?.address ?? "Pickup"} →{" "}
                      {dropoff?.address ?? "Dropoff"}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusStyle[b.status] ?? "bg-white/10"}`}
                    >
                      {b.status.replaceAll("_", " ")}
                    </span>
                    <p className="mt-2 font-bold text-primary">
                      {formatZar(Number(b.total))}
                    </p>
                    <p
                      className={`mt-1 text-xs font-medium ${payStyle[b.paymentStatus ?? "UNPAID"] ?? "text-gray-500"}`}
                    >
                      {b.paymentStatus ?? "UNPAID"}
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      {formatRelative(b.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={`/track/${b.id}`}>
                    <Button size="sm" variant="outline">
                      Track
                    </Button>
                  </Link>
                  {unpaid && (
                    <div className="min-w-[160px] flex-1 sm:flex-none">
                      <CheckoutButton
                        bookingId={b.id}
                        label="Pay now"
                        className="[&_button]:h-8 [&_button]:text-xs"
                      />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {!loading && bookings.length > 0 && (
          <p className="mt-6 flex items-center justify-center gap-2 text-xs text-gray-600">
            <CreditCard className="h-3.5 w-3.5" />
            Unpaid bookings can be checked out with Stripe or demo pay.
          </p>
        )}
      </div>
    </AppShell>
  );
}
