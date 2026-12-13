"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { apiFetch } from "@/lib/store";
import { attentionLabel, shortId, typeLabel } from "@/components/admin/labels";

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  merchantStatus?: string | null;
  fulfillment?: string | null;
  createdAt: string;
  user?: { name: string; email: string };
  vendor?: { businessName: string } | null;
  driver?: { user?: { name: string } | null } | null;
  pickup?: { address?: string } | null;
  dropoff?: { address?: string } | null;
};

const REFRESH_MS = 10_000;

const route = (o: Booking) =>
  `${o.pickup?.address ?? "—"} → ${o.dropoff?.address ?? "—"}`;

function general(o: Booking) {
  if (o.driver) return o.driver.user?.name || "General";
  return o.fulfillment === "collection" ? "Collection" : "—";
}

function OrderStatus({ order }: { order: Booking }) {
  const detail = attentionLabel(order);
  return (
    <div className="space-y-1">
      <StatusBadge status={order.status} />
      {detail && <p className="text-xs text-muted">{detail}</p>}
    </div>
  );
}

export default function AdminOrdersPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const fetchBookings = useCallback(async () => {
    const res = await apiFetch("/api/bookings?scope=admin", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load");
    setBookings(data.bookings ?? []);
    setCheckedAt(new Date().toISOString());
    setError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await fetchBookings();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }, [fetchBookings]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchBookings();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    // Quiet refresh: the table stays put, and a blip does not replace it with an error.
    const timer = setInterval(() => {
      void fetchBookings().catch(() => undefined);
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [fetchBookings]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">Orders</h1>
          <p className="mt-1 text-muted">
            The latest {bookings.length || ""} orders. Refreshes every {REFRESH_MS / 1000} seconds
            {checkedAt ? ` · checked ${new Date(checkedAt).toLocaleTimeString("en-ZA")}` : ""}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {loading && bookings.length === 0 && (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {!(loading && bookings.length === 0) && (
        <>
          {/* Phone: one card per order, nothing clipped. */}
          <ul className="space-y-3 md:hidden">
            {bookings.length === 0 && (
              <li className="card-surface p-8 text-center text-muted">No bookings yet</li>
            )}
            {bookings.map((o) => (
              <li key={o.id} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{typeLabel(o.type)}</p>
                    <p className="font-mono text-xs text-muted">#{shortId(o.id)}</p>
                  </div>
                  <span className="shrink-0 font-medium">R {Number(o.total).toFixed(2)}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <OrderStatus order={o} />
                  <StatusBadge status={o.paymentStatus ?? "UNPAID"} />
                </div>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-muted">Customer</dt>
                  <dd className="min-w-0 truncate">{o.user?.name ?? "—"}</dd>
                  <dt className="text-muted">Store</dt>
                  <dd className="min-w-0 truncate">{o.vendor?.businessName ?? "—"}</dd>
                  <dt className="text-muted">General</dt>
                  <dd className="min-w-0 truncate">{general(o)}</dd>
                  <dt className="text-muted">Route</dt>
                  <dd className="min-w-0 break-words text-muted">{route(o)}</dd>
                </dl>
              </li>
            ))}
          </ul>

          {/* Tablet and up: the table, scrolling sideways rather than clipping. */}
          <div className="hidden overflow-x-auto rounded-2xl border border-foreground/10 bg-foreground/[0.03] md:block">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr className="border-b border-foreground/10">
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Store</th>
                  <th className="px-4 py-3 font-medium">General</th>
                  <th className="px-4 py-3 font-medium">Route</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Payment</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {bookings.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-muted">
                      No bookings yet
                    </td>
                  </tr>
                )}
                {bookings.map((o) => (
                  <tr
                    key={o.id}
                    className="border-b border-foreground/5 last:border-0 hover:bg-foreground/[0.02]"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-muted">#{shortId(o.id)}</td>
                    <td className="px-4 py-3">{o.user?.name ?? "—"}</td>
                    <td className="px-4 py-3 text-muted">{typeLabel(o.type)}</td>
                    <td className="px-4 py-3">{o.vendor?.businessName ?? "—"}</td>
                    <td className="px-4 py-3">{general(o)}</td>
                    <td className="max-w-[220px] truncate px-4 py-3 text-muted" title={route(o)}>
                      {route(o)}
                    </td>
                    <td className="px-4 py-3"><OrderStatus order={o} /></td>
                    <td className="px-4 py-3"><StatusBadge status={o.paymentStatus ?? "UNPAID"} /></td>
                    <td className="px-4 py-3 text-right font-medium">R {Number(o.total).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
