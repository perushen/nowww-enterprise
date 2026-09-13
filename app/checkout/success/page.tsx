"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Clock, ShieldCheck, ArrowRight, Loader2 } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
function Confirmation() {
  const params = useSearchParams();
  const reference = params.get("provider") === "paystack" ? params.get("reference") || params.get("trxref") : null;
  const sessionId = params.get("session_id");
  const requestedId = params.get("booking_id");
  const [result, setResult] = useState<{ status: "checking" | "paid" | "pending" | "unverified"; id?: string; testMode?: boolean }>({ status: "checking" });
  useEffect(() => { let active = true; async function verify() { try {
    if (!sessionId && !reference && !requestedId) { if (active) setResult({ status: "unverified" }); return; }
    const res = await fetch(reference ? `/api/checkout/paystack/confirm?reference=${encodeURIComponent(reference)}` : sessionId ? `/api/checkout/confirm?session_id=${encodeURIComponent(sessionId)}` : `/api/bookings/${encodeURIComponent(requestedId!)}`);
    const data = await res.json(); if (!res.ok) throw new Error();
    const paid = sessionId || reference ? data.paymentStatus === "paid" : data.booking?.paymentStatus === "PAID";
    if (active) setResult({ status: paid ? "paid" : "pending", id: data.bookingId || data.booking?.id, testMode: sessionId || reference ? data.testMode === true : data.booking?.aiAgentLog?.testMode === true });
  } catch { if (active) setResult({ status: "unverified" }); } } void verify(); return () => { active = false; }; }, [sessionId, reference, requestedId]);
  const title = result.status === "paid" && result.testMode ? "Test payment confirmed." : { checking: "Checking your payment…", paid: "Payment confirmed.", pending: "Your payment is pending.", unverified: "Payment not confirmed." }[result.status];
  return <AppShell><main id="main-content" className="container-narrow py-16"><div className="confirmation-panel surface-panel"><span className="noah-orb">{result.status === "checking" ? <Loader2 className="animate-spin" size={30} /> : result.status === "paid" ? <Check size={30} /> : <Clock size={30} />}</span><span className="eyebrow"><ShieldCheck size={14} /> PAYMENT STATUS</span><h1>{title}</h1>{result.testMode && <p role="note">This was a test checkout. No real money was charged.</p>}<p>{result.status === "paid" ? "Your payment has been recorded. Check your request for the latest fulfilment status." : result.status === "pending" ? "We haven’t received a successful payment confirmation yet. Check your orders for updates before trying again." : result.status === "unverified" ? "We couldn’t verify a successful payment. Sign in and check your order before making another payment." : "Waiting for a verified status from the payment service."}</p><Link href={result.id ? `/track/${result.id}` : "/orders"} className="action-primary">{result.id ? "View request" : "View orders"} <ArrowRight size={16} /></Link></div></main></AppShell>;
}
export default function CheckoutSuccessPage() { return <Suspense fallback={<div className="loading-page">Checking payment…</div>}><Confirmation /></Suspense>; }
