"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  createdAt: string;
  user?: { name: string; email: string };
  pickup?: { address?: string } | null;
  dropoff?: { address?: string } | null;
};

const statusStyle: Record<string, string> = {
  PENDING: "bg-yellow-500/15 text-warning",
  ASSIGNED: "bg-blue-500/15 text-primary",
  IN_PROGRESS: "bg-primary/15 text-primary",
  COMPLETED: "bg-emerald-500/15 text-primary",
  CANCELLED: "bg-red-500/15 text-danger",
};

export default function AdminOrdersPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch("/api/bookings");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load");
      setBookings(data.bookings ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initial = setTimeout(() => void load(), 0);
    return () => clearTimeout(initial);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Orders</h1>
          <p className="mt-1 text-muted">Live bookings from PostgreSQL</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {loading && (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {!loading && (
        <div className="overflow-hidden rounded-2xl border border-foreground/10 bg-foreground/[0.03]">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr className="border-b border-foreground/10">
                <th className="px-6 py-3 font-medium">ID</th>
                <th className="px-6 py-3 font-medium">Customer</th>
                <th className="px-6 py-3 font-medium">Type</th>
                <th className="px-6 py-3 font-medium">Route</th>
                <th className="px-6 py-3 font-medium">Status</th>
                <th className="px-6 py-3 font-medium">Pay</th>
                <th className="px-6 py-3 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {bookings.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-muted">
                    No bookings yet
                  </td>
                </tr>
              )}
              {bookings.map((o) => (
                <tr
                  key={o.id}
                  className="border-b border-foreground/5 last:border-0 hover:bg-foreground/[0.02]"
                >
                  <td className="px-6 py-3 font-mono text-xs text-muted">
                    {o.id.slice(0, 12)}…
                  </td>
                  <td className="px-6 py-3">{o.user?.name ?? "—"}</td>
                  <td className="px-6 py-3 text-muted">{o.type}</td>
                  <td className="max-w-[200px] truncate px-6 py-3 text-muted">
                    {(o.pickup as { address?: string } | null)?.address ?? "—"} →{" "}
                    {(o.dropoff as { address?: string } | null)?.address ?? "—"}
                  </td>
                  <td className="px-6 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusStyle[o.status] ?? "bg-foreground/10"}`}
                    >
                      {o.status.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td className="px-6 py-3 text-xs text-muted">
                    {o.paymentStatus ?? "UNPAID"}
                  </td>
                  <td className="px-6 py-3 text-right font-medium">
                    R {Number(o.total).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
