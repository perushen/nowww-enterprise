"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardList, Loader2, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { Money } from "@/components/ui/money";
import { formatRelative, asPlace } from "@/lib/utils";
import { apiFetch, useSession } from "@/lib/store";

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

export default function OrdersPage() {
  const session = useSession();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
    }
    try {
      // apiFetch attaches demo identity headers when signed in
      const res = await apiFetch("/api/bookings?take=40");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load");
      setBookings(data.bookings ?? []);
    } catch (e) {
      if (!opts?.silent) {
        setError(e instanceof Error ? e.message : "Failed to load");
      }
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // Live refresh while signed in so status / payment updates land without manual refresh
    if (!session.userId) return;
    const t = setInterval(() => void load({ silent: true }), 5000);
    return () => clearInterval(t);
  }, [load, session.userId]);

  const totals = useMemo(() => {
    const paid = bookings
      .filter((b) => b.paymentStatus === "PAID")
      .reduce((s, b) => s + (b.total || 0), 0);
    const open = bookings.filter(
      (b) =>
        !b.paymentStatus ||
        b.paymentStatus === "UNPAID" ||
        b.paymentStatus === "FAILED",
    ).length;
    return { paid, open, count: bookings.length };
  }, [bookings]);

  return (
    <AppShell>
      <div className="container-app max-w-3xl py-8 sm:py-10">
        <PageHeader
          title="Orders"
          description="Live bookings, payment status and tracking."
          icon={<ClipboardList className="h-6 w-6" />}
          action={
            <Button variant="outline" size="sm" onClick={() => void load()}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
          }
        />

        {!loading && !error && bookings.length > 0 && (
          <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-center sm:px-4">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                Orders
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums sm:text-xl">
                {totals.count}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-center sm:px-4">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                Unpaid
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-amber-300 sm:text-xl">
                {totals.open}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-center sm:px-4">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                Paid GMV
              </p>
              <p className="mt-1 text-sm font-bold text-primary sm:text-base">
                <Money amount={totals.paid} size="sm" />
              </p>
            </div>
          </div>
        )}

        {loading && (
          <div className="flex justify-center py-20 text-zinc-500">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        )}

        {error && (
          <div className="card-surface p-6 text-center">
            <p className="text-sm text-red-400">{error}</p>
            <p className="mt-2 text-xs text-zinc-500">
              Check database connectivity and try again.
            </p>
            <Button className="mt-4" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        )}

        {!loading && !error && bookings.length === 0 && (
          <EmptyState
            title="No orders yet"
            description="Book a ride, talk to Noah, or place a universal order to see activity here."
            primaryHref="/agent"
            primaryLabel="Talk to Noah"
            secondaryHref="/ride"
            secondaryLabel="Book a ride"
          />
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
              <li key={b.id} className="card-surface p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold tracking-tight">{b.type}</p>
                      <StatusBadge status={b.status} />
                      {b.paymentStatus && (
                        <StatusBadge status={b.paymentStatus} />
                      )}
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-zinc-600">
                      {b.id}
                    </p>
                    <p className="mt-2 text-sm text-zinc-400">
                      {pickup?.address || "—"}
                      {dropoff?.address ? ` → ${dropoff.address}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-zinc-600">
                      {formatRelative(b.createdAt)}
                      {b.user?.name ? ` · ${b.user.name}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <Money amount={b.total} />
                    <div className="mt-3 flex flex-col items-end gap-2">
                      <Link
                        href={`/track/${b.id}`}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Track
                      </Link>
                      {unpaid && <CheckoutButton bookingId={b.id} />}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </AppShell>
  );
}
