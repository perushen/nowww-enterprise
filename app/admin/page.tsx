"use client";

import { useEffect, useState } from "react";
import {
  Package,
  Store,
  Users,
  TrendingUp,
  Clock,
  CheckCircle2,
  Truck,
  Loader2,
  RefreshCw,
  Car,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatZar } from "@/lib/utils";
import { apiFetch } from "@/lib/store";

type StatsPayload = {
  stats: {
    bookingsToday: number;
    totalUsers: number;
    activeVendors: number;
    onlineDrivers: number;
    gmv: number;
    paidCount: number;
  };
  recentBookings: Array<{
    id: string;
    type: string;
    status: string;
    total: number;
    paymentStatus?: string;
    createdAt: string;
    user?: { name: string };
  }>;
  serviceMix: Array<{ name: string; pct: number }>;
};

const statusStyle: Record<string, string> = {
  PENDING: "bg-yellow-500/15 text-warning",
  ASSIGNED: "bg-blue-500/15 text-primary",
  IN_PROGRESS: "bg-primary/15 text-primary",
  COMPLETED: "bg-emerald-500/15 text-primary",
  CANCELLED: "bg-red-500/15 text-danger",
};

const statusIcon: Record<string, typeof Clock> = {
  PENDING: Clock,
  ASSIGNED: CheckCircle2,
  IN_PROGRESS: Truck,
  COMPLETED: CheckCircle2,
};

export default function AdminDashboard() {
  const [data, setData] = useState<StatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(opts?: { silent?: boolean }) {
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await apiFetch("/api/stats", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load stats");
      setData(json);
    } catch (e) {
      if (!opts?.silent) {
        setError(e instanceof Error ? e.message : "Failed");
      }
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }

  useEffect(() => {
    const initial = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load({ silent: true }), 8000);
    return () => { clearTimeout(initial); clearInterval(t); };
  }, []);

  const s = data?.stats;
  const cards = [
    {
      label: "Bookings today",
      value: s ? String(s.bookingsToday) : "—",
      icon: Package,
    },
    {
      label: "Active vendors",
      value: s ? String(s.activeVendors) : "—",
      icon: Store,
    },
    {
      label: "Users",
      value: s ? String(s.totalUsers) : "—",
      icon: Users,
    },
    {
      label: "GMV paid (ZAR)",
      value: s ? formatZar(s.gmv) : "—",
      icon: TrendingUp,
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Control tower</h1>
          <p className="mt-1 text-muted">
            Review exceptions, requests and the latest reported activity.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {s && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-primary">
              <Car className="h-3.5 w-3.5" />
              {s.onlineDrivers} drivers online
            </span>
          )}
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {data && <section className="card-surface p-5"><h2 className="text-xl mb-2">Needs attention</h2><p className="text-sm text-muted mb-4">From the most recent requests returned by the service.</p>{data.recentBookings.filter(b => b.status === "PENDING" || b.paymentStatus === "FAILED").length ? data.recentBookings.filter(b => b.status === "PENDING" || b.paymentStatus === "FAILED").map(b => <a key={b.id} href="/admin/orders" className="flex justify-between gap-4 py-3 border-b border-border text-sm"><span>{b.id.slice(0,10)}</span><span>{b.paymentStatus === "FAILED" ? "Payment needs review" : "Awaiting assignment"}</span></a>) : <p className="text-muted text-sm">No exceptions in this selection.</p>}</section>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm text-muted">{label}</span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <p className="text-2xl font-bold tracking-tight">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] lg:col-span-2">
          <div className="flex items-center justify-between border-b border-foreground/10 px-6 py-4">
            <h2 className="font-semibold">Recent bookings</h2>
            <a
              href="/admin/orders"
              className="text-sm text-primary hover:underline"
            >
              View all
            </a>
          </div>
          {loading && !data ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-foreground/5">
                    <th className="px-6 py-3 font-medium">Booking</th>
                    <th className="px-6 py-3 font-medium">Customer</th>
                    <th className="px-6 py-3 font-medium">Type</th>
                    <th className="px-6 py-3 font-medium">Status</th>
                    <th className="px-6 py-3 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.recentBookings ?? []).length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-6 py-10 text-center text-muted"
                      >
                        No bookings yet. Create one from /ride or /order.
                      </td>
                    </tr>
                  )}
                  {(data?.recentBookings ?? []).map((order) => {
                    const StatusIcon = statusIcon[order.status] ?? Clock;
                    return (
                      <tr
                        key={order.id}
                        className="border-b border-foreground/5 last:border-0 hover:bg-foreground/[0.02]"
                      >
                        <td className="px-6 py-3 font-mono text-xs text-muted">
                          {order.id.slice(0, 12)}…
                        </td>
                        <td className="px-6 py-3">
                          {order.user?.name ?? "—"}
                        </td>
                        <td className="px-6 py-3 text-muted">
                          {order.type}
                        </td>
                        <td className="px-6 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${statusStyle[order.status] ?? "bg-foreground/10"}`}
                          >
                            <StatusIcon className="h-3 w-3" />
                            {order.status.replaceAll("_", " ")}
                          </span>
                        </td>
                        <td className="px-6 py-3 text-right font-medium">
                          {formatZar(Number(order.total))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-6">
            <h2 className="mb-4 font-semibold">Service mix</h2>
            <ul className="space-y-4">
              {(data?.serviceMix ?? []).map((item) => (
                <li key={item.name}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span className="text-muted">{item.name}</span>
                    <span className="text-muted">{item.pct}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-foreground/10">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.min(100, item.pct)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-primary/25 bg-primary/10 p-6">
            <h2 className="mb-2 font-semibold text-primary">Ops insight</h2>
            <p className="text-sm leading-relaxed text-muted">
              {s && s.bookingsToday > 0
                ? `${s.bookingsToday} booking${s.bookingsToday === 1 ? "" : "s"} today · ${s.paidCount} paid · ${s.onlineDrivers} drivers available.`
                : "No bookings yet today. Seed the DB or place a ride to populate the dashboard."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
