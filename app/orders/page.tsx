"use client";
import { apiFetch } from "@/lib/store";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ListChecks, RefreshCw, LockKeyhole, ArrowRight } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { StatusBadge } from "@/components/ui/status-badge";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { formatZar, asPlace, formatRelative } from "@/lib/utils";
import { customerOrderLine } from "@/lib/customer-order-status";
import { canDownloadOrderReceipt } from "@/lib/order-receipt-status";
type Booking = { cashLive?: boolean; cashRehearsal?: boolean; id: string; type: string; status: string; total: number; paymentStatus: string; merchantStatus?: string | null; fulfillment?: string | null; vendor?: { businessName: string } | null; createdAt: string; pickup?: unknown; dropoff?: unknown; aiAgentLog?: { fulfillment?: string; items?: Array<{ name: string; quantity: number }> } };
function DownloadOrderReceipt({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch(`/api/bookings/${encodeURIComponent(id)}/receipt`, { cache: "no-store" });
      if (!response.ok) throw new Error("Receipt not available yet. Try again later.");
      const file = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = file;
      anchor.download = `nowww-order-receipt-${id}.txt`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(file), 1_000);
    } catch {
      setError("Couldn’t download this receipt. Try again later.");
    } finally {
      setBusy(false);
    }
  }
  return <div><button type="button" className="text-link" onClick={download} disabled={busy}>
    {busy ? "Downloading receipt…" : "Download receipt"}
  </button>{error && <p role="alert" className="text-sm">{error}</p>}</div>;
}
export default function OrdersPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [scope, setScope] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState("active");
  useEffect(() => { let active = true; async function load() { try { const res = await apiFetch("/api/bookings?take=40", { cache: "no-store" }); const data = await res.json(); if (res.status === 401) { if (active) { setScope("anonymous"); setBookings([]); setError(""); } return; } if (!res.ok) throw new Error(); if (active) { setBookings(data.bookings || []); setScope(data.scope || "self"); setError(""); } } catch { if (active) setError("Your orders couldn’t be refreshed. Please try again."); } finally { if (active) setLoading(false); } } void load(); const timer = setInterval(() => void load(), 10000); return () => { active = false; clearInterval(timer); }; }, [attempt]);
  async function confirmCollected(id: string) {
    try {
      const res = await apiFetch("/api/agent/collected", { method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId:id,confirmed:true}) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setAttempt(value=>value+1);
    } catch(e) { setError(e instanceof Error ? e.message : "Could not confirm collection"); }
  }
  const closed = (booking: Booking) => ["COMPLETED", "CANCELLED"].includes(booking.status);
  const shown = bookings.filter((booking) => tab === "history" ? closed(booking) : !closed(booking));
  return <AppShell><main id="main-content" className="container-app max-w-4xl pb-24"><div className="page-intro"><span className="eyebrow">EVERYTHING, IN ONE PLACE</span><h1>Your orders.</h1><p>See where things stand and what happens next.</p></div><div className="page-toolbar"><nav className="category-tabs mb-0" aria-label="Order history"><button aria-pressed={tab === "active"} onClick={() => setTab("active")}>In progress</button><button aria-pressed={tab === "history"} onClick={() => setTab("history")}>History</button></nav><button className="action-secondary" onClick={() => { setLoading(true); setAttempt(attempt + 1); }} disabled={loading}><RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh</button></div>
    {loading ? <div className="empty-panel" role="status"><RefreshCw size={24} className="animate-spin" /><p>Loading your orders…</p></div> : error ? <div className="empty-panel" role="alert"><h2>A moment, please.</h2><p>{error}</p></div> : scope === "anonymous" ? <div className="empty-panel"><LockKeyhole size={38} strokeWidth={1.3} /><h2>Your day belongs to you.</h2><p>Sign in to see your requests, payment status and delivery updates.</p><Link className="action-primary" href="/auth/sign-in?next=%2Forders">Sign in to view orders <ArrowUpRight size={16} /></Link></div> : !shown.length ? <div className="empty-panel"><ListChecks size={38} strokeWidth={1.3} /><h2>{tab === "active" ? "Nothing in motion just yet." : "A fresh start."}</h2><p>{tab === "active" ? "Your next request will appear here. Explore the marketplace or work through an idea with Noah." : "Completed and cancelled requests will appear here."}</p><Link className="action-primary" href="/explore">Explore marketplace <ArrowUpRight size={16} /></Link></div> : <ul className="order-list">{shown.map((booking) => <li className="order-item" key={booking.id}><header><div><span className="eyebrow">{booking.vendor?.businessName ?? (booking.type === "RIDE" ? "Ride" : booking.type === "DELIVERY" ? "Delivery" : "Order")}</span><h2>{asPlace(booking.dropoff)?.address || asPlace(booking.pickup)?.address || "Your request"}</h2><p>{formatRelative(booking.createdAt)} · Ref {booking.id.slice(0, 10)}</p></div><span>{formatZar(booking.total)}</span></header><p className="text-sm">{booking.cashRehearsal && booking.status === "COMPLETED" ? "Test handover complete. No real money collected." : booking.cashLive && !closed(booking) ? "Cash due on delivery. Open tracking for your latest status." : customerOrderLine({ ...booking, fulfillment: booking.fulfillment ?? booking.aiAgentLog?.fulfillment })}{booking.status === "CANCELLED" && booking.paymentStatus === "PAID" ? " We're arranging your refund." : booking.paymentStatus === "REFUNDED" ? (booking.cashLive ? " Cash refund recorded." : " Refund sent to your bank.") : ""}</p><div className="order-item-status">{booking.aiAgentLog?.fulfillment === "collection" && booking.status === "ARRIVED" ? <span>Ready for collection</span> : <StatusBadge status={booking.status} />}{!closed(booking) && <StatusBadge status={booking.paymentStatus} />}</div><footer>{booking.aiAgentLog?.fulfillment === "collection" && booking.status === "ARRIVED" && <button className="action-primary" onClick={() => void confirmCollected(booking.id)}>I have collected my order</button>}<Link href={`/track/${booking.id}`} className="text-link">{booking.type === "RIDE" ? "View ride" : "View order"} <ArrowRight size={16} /></Link>{!booking.cashLive && !closed(booking) && ["UNPAID", "PENDING", "FAILED"].includes(booking.paymentStatus) && <CheckoutButton bookingId={booking.id} />}{canDownloadOrderReceipt(booking) && <DownloadOrderReceipt id={booking.id} />}</footer></li>)}</ul>}</main></AppShell>;
}
