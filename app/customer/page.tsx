"use client";
import { NoahCustomerProfile } from "@/components/agent/noah-customer-profile";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Radio } from "lucide-react";
import { PortalShell } from "@/components/portals/portal-shell";
import { Button, buttonClassName } from "@/components/ui/button";
import { StatusBadge, statusLabel } from "@/components/ui/status-badge";
import { typeLabel } from "@/components/admin/labels";
import { useSession, apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";

function CustomerOnboardRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/onboard/customer");
  }, [router]);
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">
      Opening customer onboarding…
    </div>
  );
}

const nav = [
  { href: "/customer", label: "Home" },
  { href: "/agent", label: "Noah" },
  { href: "/ride", label: "Ride" },
  { href: "/explore", label: "Feed" },
  { href: "/order", label: "Order" },
  { href: "/orders", label: "Orders" },
];

type Booking = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
};

type Notif = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
  data?: { bookingId?: string; href?: string } | null;
};

export default function CustomerPortalPage() {
  const userId = useSession(s => s.userId);
  const role = useSession(s => s.role);
  const hydrated = useSyncExternalStore(
    useCallback(notify => useSession.persist.onFinishHydration(notify), []),
    () => useSession.persist.hasHydrated(),
    () => false,
  );
  if (!hydrated) return <div role="status" className="p-8 text-center text-muted">Loading your account…</div>;
  // Changing account remounts all private dashboard state; late responses from
  // the previous account can only reach its unmounted component.
  return <CustomerDashboard key={`${userId}:${role}`} />;
}

function CustomerDashboard() {
  const session = useSession();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [alerts, setAlerts] = useState<Notif[]>([]);
  const [liveTick, setLiveTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const signedIn = Boolean(session.userId && session.role);

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    try {
      const [bRes, nRes] = await Promise.all([
        apiFetch("/api/customer/bookings"),
        apiFetch("/api/notifications?take=10"),
      ]);
      if (!bRes.ok || !nRes.ok) throw new Error("Could not refresh your bookings and updates. Please retry.");
      if (bRes.ok) {
        const d = await bRes.json();
        setBookings(d.bookings || []);
      }
      if (nRes.ok) {
        const d = await nRes.json();
        const list: Notif[] = (d.notifications || []).filter(
          (x: Notif) => !x.read || x.type === "DRIVER_ARRIVED",
        );
        setAlerts(list.slice(0, 6));
      }
      setError(null);
      setLoaded(true);
      setLiveTick((t) => t + 1);
    } catch {
      setError("Connection interrupted. Displayed bookings may be out of date. Please refresh.");
    }
  }, [signedIn]);

  useEffect(() => {
    const initial = setTimeout(() => void refresh(), 0);
    if (!signedIn) return () => clearTimeout(initial);
    const t = setInterval(() => void refresh(), 4000);
    return () => { clearTimeout(initial); clearInterval(t); };
  }, [refresh, signedIn]);

  if (!signedIn) {
    return <CustomerOnboardRedirect />;
  }

  const active = bookings.filter(
    (b) => !["COMPLETED", "CANCELLED"].includes(b.status),
  );

  return (
    <PortalShell title="Customer" accent="#00ff9f" nav={nav}>
      <div className="space-y-8">
        {error && <p role="alert" className="rounded-xl border border-warning/30 p-4 text-sm">{error}</p>}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-50" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
              </span>
              <span className="text-[11px] font-medium text-primary">
                Live · customer ecosystem
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight">
              Hi {session.name.split(" ")[0] || "there"}
            </h1>
            <p className="mt-1 text-sm text-muted">
              Rides, beauty, liquor and more — updates hit this portal
              in real time.
            </p>
          </div>
          {active.length > 0 && (
            <div className="flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary">
              <Radio className="h-3.5 w-3.5" />
              {active.length} active · live
            </div>
          )}
        </div>

        <NoahCustomerProfile autoInvite />

        {alerts.length > 0 && (
          <section className="rounded-2xl border border-primary/25 bg-primary/10 p-4">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary">
              <Bell className="h-4 w-4" />
              Live updates
            </h2>
            <ul className="space-y-2">
              {alerts.map((a) => {
                const href =
                  (a.data && typeof a.data === "object" && a.data.href) ||
                  (a.data?.bookingId
                    ? `/track/${a.data.bookingId}`
                    : "/orders");
                return (
                  <li key={a.id}>
                    <Link
                      href={href}
                      className="block text-sm text-foreground/90 transition hover:text-primary"
                    >
                      <span className="font-medium">{a.title}</span>
                      <span className="text-muted"> — {a.body}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              href: "/agent",
              title: "Talk to Noah",
              body: "Your personal concierge",
            },
            {
              href: "/ride",
              title: "Book a ride",
              body: "Transparent ZAR pricing",
            },
            {
              href: "/explore",
              title: "Shop feed",
              body: "Beauty, liquor, more",
            },
            {
              href: "/order",
              title: "Universal order",
              body: "Full catalogue",
            },
          ].map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="card-surface p-5 transition hover:border-primary/40"
            >
              <p className="font-semibold tracking-tight">{c.title}</p>
              <p className="mt-1 text-xs text-muted">{c.body}</p>
            </Link>
          ))}
        </div>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">My bookings</h2>
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              Refresh
            </Button>
          </div>
          {!loaded ? <p role="status" className="p-8 text-sm text-muted">{error ? "Bookings are unavailable until connection is restored." : "Loading your bookings…"}</p> : bookings.length === 0 ? (
            <div className="card-surface p-8 text-center text-sm text-muted">
              No bookings yet.{" "}
              <Link href="/agent" className="font-medium text-primary">
                Talk to Noah
              </Link>{" "}
              or{" "}
              <Link href="/ride" className="font-medium text-primary">
                book a ride
              </Link>
              .
            </div>
          ) : (
            <ul className="space-y-2">
              {bookings.map((b) => (
                <li
                  key={b.id}
                  className="card-surface flex flex-wrap items-center justify-between gap-2 p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{typeLabel(b.type)}</p>
                      <StatusBadge status={b.status} />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {statusLabel(b.paymentStatus || "UNPAID")} · Ref {b.id.slice(0, 8)}…
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums text-primary">
                      {formatZar(b.total)}
                    </span>
                    <Link href={`/track/${b.id}`} className={buttonClassName({ size: "sm", variant: "outline" })}>
                      Track live
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {liveTick > 0 && (
            <p className="mt-2 text-[10px] text-muted">
              Synced live
            </p>
          )}
        </section>
      </div>
    </PortalShell>
  );
}
