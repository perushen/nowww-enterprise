"use client";
import { apiFetch, useSession } from "@/lib/store";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowUpRight, ListChecks, RefreshCw, LockKeyhole, ArrowRight } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatZar, asPlace, formatRelative } from "@/lib/utils";
import { customerOrderLine } from "@/lib/customer-order-status";

type Booking = {
  id: string; type: string; status: string; total: number; paymentStatus: string;
  merchantStatus?: string | null; fulfillment?: string | null;
  vendor?: { businessName: string } | null; createdAt: string; pickup?: unknown; dropoff?: unknown;
  aiAgentLog?: { fulfillment?: string; items?: Array<{ name: string; quantity: number }> };
};
export default function OrdersPage() {
  const userId = useSession(s => s.userId), role = useSession(s => s.role);
  const hydrated = useSyncExternalStore(useCallback(notify => useSession.persist.onFinishHydration(notify), []),
    () => useSession.persist.hasHydrated(), () => false);
  if (!hydrated) return <AppShell><main id="main-content" className="container-app p-8" role="status">Loading your account…</main></AppShell>;
  return <OrdersContent key={`${userId}:${role}`} owner={userId} ownerRole={role} />;
}
function OrdersContent({ owner, ownerRole }: { owner: string; ownerRole: string }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [scope, setScope] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("active");
  const active = useRef(true), read = useRef<AbortController | null>(null);
  const scopeCurrent = useCallback(() => {
    const account = useSession.getState();
    return active.current && account.userId === owner && account.role === ownerRole;
  }, [owner, ownerRole]);
  const load = useCallback(async (replace = false) => {
    if (!scopeCurrent() || read.current && !replace) return;
    read.current?.abort();
    const controller = new AbortController(); read.current = controller;
    const deadline = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await apiFetch("/api/bookings?take=40", { cache: "no-store", signal: controller.signal });
      const data = await res.json();
      if (controller.signal.aborted || read.current !== controller || !scopeCurrent()) return;
      if (res.status === 401 || res.status === 403 || data.scope === "anonymous") {
        setScope("anonymous"); setBookings([]); setError(""); return;
      }
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Your orders couldn’t be refreshed. Please try again.");
      setBookings(data.bookings || []); setScope(data.scope || "self"); setError("");
    } catch {
      if (scopeCurrent() && read.current === controller) setError("Your orders couldn’t be refreshed. Please try again. Some information may be out of date.");
    } finally {
      clearTimeout(deadline);
      if (scopeCurrent() && read.current === controller) { read.current = null; setLoading(false); }
    }
  }, [scopeCurrent]);
  useEffect(() => {
    active.current = true;
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") void load(); }, 10000);
    const visible = () => { if (document.visibilityState === "visible") void load(true); else { read.current?.abort(); read.current = null; } };
    document.addEventListener("visibilitychange", visible);
    return () => { active.current = false; clearTimeout(initial); clearInterval(timer); read.current?.abort(); document.removeEventListener("visibilitychange", visible); };
  }, [load]);
  const closed = (booking: Booking) => ["COMPLETED", "CANCELLED"].includes(booking.status);
  const shown = bookings.filter(booking => tab === "history" ? closed(booking) : !closed(booking));
  return <AppShell><main id="main-content" className="container-app max-w-4xl pb-24">
    <div className="page-intro"><span className="eyebrow">EVERYTHING, IN ONE PLACE</span><h1>Your orders.</h1><p>See where things stand and what happens next.</p></div>
    <div className="page-toolbar"><nav className="category-tabs mb-0" aria-label="Order history">
      <button aria-pressed={tab === "active"} onClick={() => setTab("active")}>In progress</button>
      <button aria-pressed={tab === "history"} onClick={() => setTab("history")}>History</button>
    </nav><button className="action-secondary" onClick={() => { setLoading(true); void load(true); }} disabled={loading}><RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh</button></div>
    {error && <div className="card-surface p-4 mb-4" role="alert"><p>{error}</p></div>}
    {loading && !bookings.length ? <div className="empty-panel" role="status"><RefreshCw size={24} className="animate-spin" /><p>Loading your orders…</p></div>
      : scope === "anonymous" ? <div className="empty-panel"><LockKeyhole size={38} strokeWidth={1.3} /><h2>Your day belongs to you.</h2><p>Sign in to see your requests, payment status and delivery updates.</p><Link className="action-primary" href="/auth/sign-in?next=%2Forders">Sign in to view orders <ArrowUpRight size={16} /></Link></div>
      : !shown.length && !error ? <div className="empty-panel"><ListChecks size={38} strokeWidth={1.3} /><h2>{tab === "active" ? "Nothing in motion just yet." : "A fresh start."}</h2><p>{tab === "active" ? "Your next request will appear here. Explore the marketplace or work through an idea with Noah." : "Completed and cancelled requests will appear here."}</p><Link className="action-primary" href="/explore">Explore marketplace <ArrowUpRight size={16} /></Link></div>
      : <ul className="order-list">{shown.map(booking => {
        const collection = (booking.fulfillment ?? booking.aiAgentLog?.fulfillment) === "collection";
        return <li className="order-item" key={booking.id}>
          <header><div><span className="eyebrow">{booking.vendor?.businessName ?? (booking.type === "RIDE" ? "Ride" : booking.type === "DELIVERY" ? "Delivery" : "Order")}</span><h2>{asPlace(booking.dropoff)?.address || asPlace(booking.pickup)?.address || "Your request"}</h2><p>{formatRelative(booking.createdAt)} · Ref {booking.id.slice(0, 10)}</p></div><span>{formatZar(booking.total)}</span></header>
          <p className="text-sm">{customerOrderLine({ ...booking, fulfillment: booking.fulfillment ?? booking.aiAgentLog?.fulfillment })}{booking.status === "CANCELLED" && booking.paymentStatus === "PAID" ? " We're arranging your refund." : booking.paymentStatus === "REFUNDED" ? " Refund confirmed. Your bank decides when it appears." : ""}</p>
          <div className="order-item-status">{collection && booking.status === "ARRIVED" ? <span>Ready for collection</span> : <StatusBadge status={booking.status} />}{!closed(booking) && <StatusBadge status={booking.paymentStatus} />}</div>
          <footer>
            {collection && booking.status === "ARRIVED" && booking.paymentStatus === "PAID" && scope === "self" && <Link className="action-primary" href={`/track/${booking.id}`}>View collection code</Link>}
            <Link href={`/track/${booking.id}`} className="text-link">{booking.type === "RIDE" ? "View ride" : "View order"} <ArrowRight size={16} /></Link>
            {["PAID", "REFUNDED"].includes(booking.paymentStatus) && <Link href={`/receipt/${booking.id}`} className="text-link">View receipt</Link>}
            {!closed(booking) && ["UNPAID", "PENDING", "FAILED"].includes(booking.paymentStatus) && <Link href={`/track/${booking.id}`} className="action-secondary">Continue payment</Link>}
            <Link href={`/support?bookingId=${encodeURIComponent(booking.id)}`} className="text-link">Contact support</Link>
          </footer>
        </li>;
      })}</ul>}
  </main></AppShell>;
}
