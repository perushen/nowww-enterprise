"use client";
import { apiFetch, useSession } from "@/lib/store";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ListChecks, RefreshCw, LockKeyhole, ArrowRight } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { StatusBadge } from "@/components/ui/status-badge";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { formatZar, asPlace, formatRelative } from "@/lib/utils";
import { customerOrderLine, canConfirmCollection, matchesCollectionReceipt, isDirectOrderJson, matchesCustomerOrders,canReviewCustomerPayment,paymentReviewHeld,isTestPaymentStatus,isOpenOrder,type PaymentReviewState } from "@/lib/customer-order-status";
type Booking = { paymentReview?:PaymentReviewState;canConfirmCollection?: boolean; id: string; type: string; status: string; total: number; paymentStatus: string; merchantStatus?: string | null; fulfillment?: string | null; vendor?: { businessName: string } | null; createdAt: string; pickup?: unknown; dropoff?: unknown; aiAgentLog?: { fulfillment?: string; items?: Array<{ name: string; quantity: number }> } };
export default function OrdersPage() {
  const account = useSession(state => state.userId);
  return <AccountOrders key={account} />;
}
function AccountOrders() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [scope, setScope] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState("active");
  const [collectionError, setCollectionError] = useState<{id:string; message:string}|null>(null);
  const [busyId, setBusyId] = useState<string|null>(null);
  const busy = useRef(false);
  useEffect(() => {
    let active = true, sequence = 0;
    const account = useSession.getState().userId;
    const path = "/api/bookings?take=40";
    async function load() {
      const current = ++sequence;
      const valid = () => active && current === sequence && account === useSession.getState().userId;
      try {
        const res = await apiFetch(path,{cache:"no-store",redirect:"error"});
        const data = await res.json();
        if (!valid()) return;
        if (!isDirectOrderJson(res,new URL(path,window.location.origin).href) || !matchesCustomerOrders(data,account)) throw new Error();
        setBookings(data.bookings);setScope(data.scope);setError("");
      } catch {
        if (valid()) {setScope("");setBookings([]);setError("Your orders couldn’t be refreshed. Please try again.");}
      } finally {if (valid()) setLoading(false);}
    }
    void load();
    const timer = setInterval(() => void load(),10000);
    return () => {active=false;clearInterval(timer);};
  },[attempt]);
  async function confirmCollected(id: string) {
    if (busy.current || error || scope !== "self" || !canConfirmCollection(bookings.find(b => b.id === id))) return;
    busy.current = true; setBusyId(id); setCollectionError(null);
    const account = useSession.getState().userId;
    try {
      const res = await apiFetch("/api/agent/collected", { method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId:id,confirmed:true}) });
      const data = await res.json();
      if (!matchesCollectionReceipt(res,data,id,new URL("/api/agent/collected",window.location.origin).href)) throw new Error("Collection could not be verified. Refresh your order before trying again.");
      if (useSession.getState().userId === account) setAttempt(value=>value+1);
    } catch(e) {
      if (useSession.getState().userId === account) setCollectionError({id,message:e instanceof Error ? e.message : "Could not verify collection. Refresh before trying again."});
      setAttempt(value=>value+1);
    } finally { setBookings(rows=>rows.map(b=>b.id===id?{...b,canConfirmCollection:false}:b)); busy.current = false; setBusyId(null); }
  }
  const closed = (booking: Booking) => !isOpenOrder(booking);
  const shown = bookings.filter((booking) => tab === "history" ? closed(booking) : !closed(booking));
  return <AppShell><main id="main-content" className="container-app max-w-4xl pb-24"><div className="page-intro"><span className="eyebrow">EVERYTHING, IN ONE PLACE</span><h1>Your orders.</h1><p>See where things stand and what happens next.</p></div><div className="page-toolbar"><nav className="category-tabs mb-0" aria-label="Order history"><button aria-pressed={tab === "active"} onClick={() => setTab("active")}>In progress</button><button aria-pressed={tab === "history"} onClick={() => setTab("history")}>History</button></nav><button className="action-secondary" onClick={() => { setLoading(true); setAttempt(attempt + 1); }} disabled={loading}><RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh</button></div>
    {loading ? <div className="empty-panel" role="status"><RefreshCw size={24} className="animate-spin" /><p>Loading your orders…</p></div> : error ? <div className="empty-panel" role="alert"><h2>A moment, please.</h2><p>{error}</p></div> : scope === "anonymous" ? <div className="empty-panel"><LockKeyhole size={38} strokeWidth={1.3} /><h2>Your day belongs to you.</h2><p>Sign in to see your requests, payment status and delivery updates.</p><Link className="action-primary" href="/auth/sign-in?next=%2Forders">Sign in to view orders <ArrowUpRight size={16} /></Link></div> : !shown.length ? <div className="empty-panel"><ListChecks size={38} strokeWidth={1.3} /><h2>{tab === "active" ? "Nothing in motion just yet." : "A fresh start."}</h2><p>{tab === "active" ? "Your next request will appear here. Explore the marketplace or work through an idea with Noah." : "Completed and cancelled requests will appear here."}</p><Link className="action-primary" href="/explore">Explore marketplace <ArrowUpRight size={16} /></Link></div> : <ul className="order-list">{shown.map((booking) => <li className="order-item" key={booking.id}><header><div><span className="eyebrow">{booking.vendor?.businessName ?? (booking.type === "RIDE" ? "Ride" : booking.type === "DELIVERY" ? "Delivery" : "Order")}</span><h2>{asPlace(booking.dropoff)?.address || asPlace(booking.pickup)?.address || "Your request"}</h2><p>{formatRelative(booking.createdAt)} · Ref {booking.id.slice(0, 10)}</p></div><span>{isTestPaymentStatus(booking.paymentStatus)?"Test · ":""}{formatZar(booking.total)}</span></header><p className="text-sm">{customerOrderLine(booking)}{!paymentReviewHeld(booking)&&(booking.status === "CANCELLED" && booking.paymentStatus === "PAID" ? " We're arranging your refund." : booking.paymentStatus === "REFUNDED" ? " Refund sent to your bank." : "")}</p><div className="order-item-status">{paymentReviewHeld(booking)?<><StatusBadge status={booking.paymentReview==="REFUND_REVIEW"?"REFUND_REVIEW":"PAYMENT_REVIEW"}/>{booking.status==="CANCELLED"&&<StatusBadge status="CANCELLED"/>}</>:<>{canConfirmCollection(booking) ? <span>Ready for collection</span> : booking.fulfillment === "collection" && booking.status === "ARRIVED" ? <span>Awaiting confirmation</span> : <StatusBadge status={isTestPaymentStatus(booking.paymentStatus)?booking.paymentStatus:booking.status} />}{!closed(booking)&&<StatusBadge status={booking.paymentStatus}/>}</>}</div><footer>{canConfirmCollection(booking) && <button className="action-primary" disabled={busyId !== null} onClick={() => void confirmCollected(booking.id)}>{busyId === booking.id ? "Confirming…" : "I have collected my order"}</button>}<Link href={`/track/${booking.id}`} className="text-link">{isTestPaymentStatus(booking.paymentStatus)?"View test receipt":booking.type === "RIDE" ? "View ride" : "View order"} <ArrowRight size={16} /></Link>{canReviewCustomerPayment(booking) && <CheckoutButton bookingId={booking.id} booking={booking} />}</footer>{collectionError?.id === booking.id && <p role="alert" className="text-sm text-danger">{collectionError.message}</p>}</li>)}</ul>}</main></AppShell>;
}
