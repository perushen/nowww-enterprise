"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Clock, ShieldCheck, ArrowRight, Loader2, WifiOff, RefreshCw, XCircle } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { apiFetch } from "@/lib/store";
import { checkPayment, returnParams, type PaymentReturn } from "@/lib/payment-return";

const TITLE: Record<PaymentReturn["status"], string> = {
  checking: "Checking your payment…",
  paid: "Payment confirmed.",
  pending: "Your payment is pending.",
  failed: "Your payment did not go through.",
  cancelled: "This request was cancelled.",
  unverified: "Payment not confirmed.",
  offline: "We could not check your payment.",
};

const BODY: Record<PaymentReturn["status"], string> = {
  checking: "Waiting for a verified status from the payment service.",
  paid: "Your payment has been recorded. Check your request for the latest fulfilment status.",
  pending: "We haven’t received a successful payment confirmation yet. Check your orders for updates before trying again.",
  // The provider has answered that this attempt failed or was abandoned, so
  // there is nothing to wait for. Paying again uses the same checkout.
  failed: "The payment service told us this payment was not completed. Your order is still open, and you can try paying again.",
  cancelled: "Do not pay again. Check your order for the latest payment status.",
  unverified: "We couldn’t verify a successful payment. Sign in and check your order before making another payment.",
  // Nothing is known, so nothing is claimed -- only that paying again now
  // could charge twice.
  offline: "No connection, so we could not ask whether your payment went through. Do not pay again yet. This page checks again as soon as you are back online.",
};

function Confirmation() {
  const search = useSearchParams();
  const params = useMemo(() => returnParams(new URLSearchParams(search.toString())), [search]);
  const [result, setResult] = useState<PaymentReturn>({ status: "checking" });
  const latest = useRef(0);

  // Only the newest check may write: a slow answer to an earlier one must not
  // overwrite a later one.
  const verify = useCallback(async () => {
    const run = ++latest.current;
    const next = await checkPayment(params, (url) => apiFetch(url, { cache: "no-store" }));
    if (run === latest.current) setResult(next);
  }, [params]);

  const recheck = useCallback(() => {
    setResult({ status: "checking" });
    void verify();
  }, [verify]);

  useEffect(() => {
    void verify();
    // Back online is the moment an answer becomes possible; do not make the
    // customer find a button to get it.
    window.addEventListener("online", recheck);
    return () => window.removeEventListener("online", recheck);
  }, [verify, recheck]);

  const { status } = result;
  const id = "id" in result ? result.id : undefined;
  const testMode = "testMode" in result && result.testMode;
  const title = status === "paid" && testMode ? "Test payment confirmed." : TITLE[status];
  const canRetry = status === "offline" || status === "pending";
  const body = result.status === "cancelled" && result.paymentObserved
    ? "The payment service confirmed a payment on this cancelled request. Do not pay again. Check your order for refund updates."
    : BODY[status];

  return (
    <AppShell>
      <main id="main-content" className="container-narrow py-16">
        <div className="confirmation-panel surface-panel">
          <span className="noah-orb">
            {status === "checking" ? <Loader2 className="animate-spin" size={30} />
              : status === "paid" ? <Check size={30} />
              : status === "offline" ? <WifiOff size={30} />
              : status === "failed" || status === "cancelled" ? <XCircle size={30} />
              : <Clock size={30} />}
          </span>
          <span className="eyebrow"><ShieldCheck size={14} /> PAYMENT STATUS</span>
          <h1 aria-live="polite">{title}</h1>
          {testMode && <p role="note">This was a test checkout. No real money was charged.</p>}
          <p>{body}</p>
          <div className="flex flex-wrap justify-center gap-3">
            {canRetry && (
              <button type="button" className="action-secondary" onClick={recheck}>
                <RefreshCw size={16} /> Check again
              </button>
            )}
            {status === "failed" && id ? (
              // The order page carries the pay button, which reopens the same
              // checkout rather than starting a second charge.
              <Link href={`/track/${id}`} className="action-primary">
                Try paying again <ArrowRight size={16} />
              </Link>
            ) : (
              <Link href={id ? `/track/${id}` : "/orders"} className="action-primary">
                {id ? "View request" : "View orders"} <ArrowRight size={16} />
              </Link>
            )}
          </div>
        </div>
      </main>
    </AppShell>
  );
}

export default function CheckoutSuccessPage() {
  return <Suspense fallback={<div className="loading-page">Checking payment…</div>}><Confirmation /></Suspense>;
}
