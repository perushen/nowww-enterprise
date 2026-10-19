"use client";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Loader2, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { CartSummary } from "@/components/marketplace/catalogue";
import { AddressSearch } from "@/components/map/address-search";
import { useSession, apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";
import type { Place } from "@/lib/transport";
import type { CommerceQuote } from "@/lib/agent-commerce";
import { PILOT_PROPOSAL } from "@/lib/pilot-proposal";

/**
 * Review and pay for a marketplace basket.
 *
 * This page used to be a dead end: it showed a subtotal, said "awaiting a
 * confirmed quote", and disabled the button. A customer could fill a basket from
 * any storefront and then had nowhere to go, even though the quote, confirm and
 * checkout pipeline already worked from Noah's basket.
 *
 * Every number shown here comes from the server. The basket is a proposal of
 * intent; /api/agent/quote prices it against the live catalogue and a real road
 * route, and the signed token that comes back is what /api/agent/confirm will
 * honour. The subtotal in the cart panel is the customer's own arithmetic and is
 * labelled as such — it is never the number they are asked to approve.
 */

const money = (cents: number) => formatZar(cents / 100);

function ReviewRequest({ owner, ownerRole }: { owner: string; ownerRole: string }) {
  const search = useSearchParams();
  const cart = useSession((s) => s.cart);
  const clearCart = useSession((s) => s.clearCart);
  const location = useSession((s) => s.location);
  const setProfile = useSession((s) => s.setProfile);

  const [fulfillment, setFulfillment] = useState<"delivery" | "collection">(search.get("fulfillment") === "collection" ? "collection" : "delivery");
  // A null draft follows the persisted Explore location, including hydration.
  // Once edited, unconfirmed text never reuses the previous coordinates.
  const [deliveryDraft, setDeliveryDraft] = useState<{ address: string; destination: Place | null } | null>(null);
  const savedDestination = location && Number.isFinite(location.lat) && Number.isFinite(location.lng) && Math.abs(location.lat) <= 90 && Math.abs(location.lng) <= 180 && location.label.trim().length >= 3
    ? { address: location.label, lat: location.lat, lng: location.lng } : null;
  const address = deliveryDraft ? deliveryDraft.address : savedDestination?.address ?? "";
  const destination = deliveryDraft ? deliveryDraft.destination : savedDestination;

  const [review, setReview] = useState<{ quote: CommerceQuote; token: string; signature: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signIn, setSignIn] = useState(false);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState("");
  const [recoveryId, setRecoveryId] = useState<string | null>(null);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [recovered, setRecovered] = useState(false);
  // Share Noah's opaque owner-scoped recovery reference: changing channels or
  // reloading must not turn an interrupted confirmation into another order.
  const recoveryKey = `noah-order-recovery:${owner || "guest"}`;
  const active = useRef(true), busyRef = useRef(false), pending = useRef<AbortController | null>(null);
  const current = () => active.current && useSession.getState().userId === owner && useSession.getState().role === ownerRole;
  useEffect(() => {
    active.current = true;
    const restore = () => {
      if (!active.current) return;
      try {
        const raw = localStorage.getItem(recoveryKey);
        const saved = raw ? JSON.parse(raw) : null;
        if (raw && (!saved || Object.keys(saved).length !== 1 || typeof saved.quoteId !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(saved.quoteId))) throw new Error("Invalid order reference");
        setRecoveryId(saved?.quoteId ?? null); setUncertain(Boolean(saved)); setRecoveryReady(true);
      } catch { setUncertain(true); setRecoveryReady(false); setError("Order recovery storage is unavailable. Check Orders before trying checkout on this browser."); }
    };
    const storage = (event: StorageEvent) => {
      if (event.key !== recoveryKey) return;
      pending.current?.abort(); busyRef.current = false; setBusy(false); setReview(null); setBookingId(""); setRecovered(false); restore();
    };
    queueMicrotask(restore); window.addEventListener("storage", storage);
    return () => { active.current = false; pending.current?.abort(); window.removeEventListener("storage", storage); };
  }, [recoveryKey]);
  function clearRecovery(quoteId: string) {
    const saved = JSON.parse(localStorage.getItem(recoveryKey) || "null");
    if (!saved || saved.quoteId !== quoteId || Object.keys(saved).length !== 1) throw new Error("The order reference changed");
    localStorage.removeItem(recoveryKey);
    if (localStorage.getItem(recoveryKey)) throw new Error("The order reference could not be cleared");
    setRecoveryId(null); setUncertain(false);
  }
  const locked = !recoveryReady || Boolean(recoveryId || bookingId || recovered);

  const items = cart.map((line) => ({ productId: line.id, quantity: line.qty }));
  const ownSubtotal = cart.reduce((sum, line) => sum + line.price * line.qty, 0);

  // A quote describes one exact basket, fulfilment and address. Rather than
  // clearing it in an effect whenever any of those move, the quote carries the
  // signature it was priced for and is simply not used once that stops matching.
  // Nobody can approve a total that no longer describes what they are buying.
  const signature = JSON.stringify([items, fulfillment, destination?.lat, destination?.lng]);
  const fresh = review && review.signature === signature ? review : null;

  async function quote() {
    if (!current() || busyRef.current || locked || uncertain) return;
    busyRef.current = true; setBusy(true); setError(""); setSignIn(false);
    const controller = new AbortController(); pending.current = controller;
    try {
      const res = await apiFetch("/api/agent/quote", {
        method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, fulfillment, destination: fulfillment === "delivery" ? destination : undefined }),
      });
      const data = await res.json();
      if (!current() || controller.signal.aborted) return;
      if (res.status === 401) { setSignIn(true); return; }
      if (!res.ok) throw new Error(data.error || "Could not price this basket");
      setReview({ quote: data.quote, token: data.token, signature });
    } catch (e) { if (current() && !controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not price this basket"); }
    finally { if (current() && !controller.signal.aborted) { busyRef.current = false; setBusy(false); } }
  }

  async function placeAndPay() {
    if (!current() || busyRef.current || !recoveryReady || uncertain || !fresh || fresh.quote.proposalOnly) return;
    busyRef.current = true; setBusy(true); setError("");
    const controller = new AbortController(); pending.current = controller;
    const isCurrent = () => current() && !controller.signal.aborted;
    let confirming = false;
    try {
      let originalId = bookingId;
      if (!originalId) {
        // A safe marker is required before the consequential request. Never
        // persist the signed token, basket, address or payment credentials.
        const existing = localStorage.getItem(recoveryKey);
        if (existing) { setUncertain(true); setError("An original order still needs checking before another confirmation. Check Orders."); return; }
        if (!/^[a-zA-Z0-9_-]{1,160}$/.test(fresh.quote.id)) throw new Error("The order reference could not be saved. Check Orders before trying again.");
        const marker = JSON.stringify({ quoteId: fresh.quote.id });
        localStorage.setItem(recoveryKey, marker);
        if (localStorage.getItem(recoveryKey) !== marker) throw new Error("Checkout has not started: this browser could not save the order reference.");
        setRecoveryId(fresh.quote.id); confirming = true;
        const confirmRes = await apiFetch("/api/agent/confirm", {
          method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: fresh.token, confirmed: true }),
        });
        const confirmed = await confirmRes.json();
        if (!isCurrent()) return;
        if (!confirmRes.ok) {
          if ([400, 401, 403, 404, 422].includes(confirmRes.status) || (confirmRes.status === 409 && confirmed.code === "confirmation_rejected")) {
            clearRecovery(fresh.quote.id); confirming = false; setReview(null);
          }
          if (confirmRes.status === 401) setSignIn(true);
          throw new Error(confirmed.error || "Could not place this order");
        }
        if (typeof confirmed.bookingId !== "string" || !confirmed.bookingId.trim()) throw new Error("The original order could not be verified.");
        originalId = confirmed.bookingId; setBookingId(originalId); confirming = false;
        if (confirmed.paymentStatus === "PAID") { window.location.assign("/track/" + encodeURIComponent(originalId)); return; }
      }
      let payRes: Response, payment;
      try {
        payRes = await apiFetch("/api/checkout", {
          method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId: originalId, provider: "auto" }),
        });
        payment = await payRes.json();
      } catch { throw new Error("Checkout was interrupted. Your original order is saved. Check its payment status before trying again."); }
      if (!isCurrent()) return;
      if (!payRes.ok) throw new Error(payment.error || "Payment could not be opened. Check the original request status.");
      if (payment.mode === "proposal") {
        setPreviewNotice(payment.notice || "This merchant is a pilot proposal. No card was charged and nothing will be delivered."); return;
      }
      const url = safeCheckoutUrl(payment.url, payment.provider);
      clearCart(); window.location.assign(url);
    } catch (e) {
      if (isCurrent()) {
        if (confirming) { setUncertain(true); setError("We couldn’t verify whether the order was created. Check the original order before trying again."); }
        else setError(e instanceof Error ? e.message : "Checkout could not open. Check the original request status.");
      }
    } finally { if (isCurrent()) { busyRef.current = false; setBusy(false); } }
  }

  async function checkOriginalOrder() {
    if (!current() || busyRef.current || !recoveryReady || !recoveryId) return;
    busyRef.current = true; setBusy(true); setError("");
    const controller = new AbortController(); pending.current = controller;
    const expected = "noah_" + recoveryId;
    try {
      const res = await apiFetch("/api/bookings/" + encodeURIComponent(expected), { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
      const data = await res.json();
      if (!current() || controller.signal.aborted) return;
      if (!res.ok || data.booking?.id !== expected || data.booking?.userId !== owner || !["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"].includes(data.booking?.status)) throw new Error("Original order not verified");
      clearRecovery(recoveryId); setBookingId(expected); setRecovered(true); setReview(null);
    } catch { if (current() && !controller.signal.aborted) setError("The original order could not be verified yet. Check Orders or try this check again. No new confirmation was sent."); }
    finally { if (current() && !controller.signal.aborted) { busyRef.current = false; setBusy(false); } }
  }

  const canQuote = cart.length > 0 && (fulfillment === "collection" || Boolean(destination));

  if (previewNotice) {
    return (
      <main id="main-content" className="container-app pb-12">
        <div className="confirmation-panel">
          <ShieldCheck size={40} />
          <h1>{PILOT_PROPOSAL}</h1>
          <p>{previewNotice}</p>
          <Link className="action-primary" href="/explore">Back to Explore <ArrowUpRight size={16} /></Link>
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="container-app pb-12">
      <div className="page-intro">
        <Link className="text-link" href="/explore"><ArrowLeft size={15} /> Back to exploring</Link>
        <h1>A moment to make it yours.</h1>
        <p>{fresh?.quote.proposalOnly ? "Review this pilot catalogue as a demonstration. It cannot create a live order." : "Review your items and delivery details before anything is placed."}</p>
        <div className="review-steps"><span>01 Choose</span><strong>02 Review</strong>{fresh?.quote.proposalOnly ? <span>{PILOT_PROPOSAL}</span> : <><span>03 Approve</span><span>04 Track</span></>}</div>
      </div>

      {uncertain && <div role="status" className="status-note"><div><p>An original order needs checking before another confirmation. This reference stays here if you reload.</p>{recoveryId && <button type="button" className="action-secondary mt-3" disabled={busy || !recoveryReady} onClick={() => void checkOriginalOrder()}>Check original order</button>} <Link className="text-link" href="/orders">Check Orders</Link></div></div>}
      {bookingId && <p role="status" className="status-note">{recovered ? "Your original order was found. No new payment has been started." : "Your order is saved. Check its payment status before starting another order."} <Link className="text-link" href={"/track/" + encodeURIComponent(bookingId)}>View your request and payment status</Link></p>}
      <div className="review-layout">
        <div className="space-y-6">
          <section className="card-surface p-6">
            <h2 className="text-xl mb-5">How would you like it?</h2>
            <div className="fulfilment-toggle mb-4" role="group" aria-label="Delivery or collection">
              <button type="button" aria-pressed={fulfillment === "delivery"} disabled={busy || locked} onClick={() => setFulfillment("delivery")}>Delivery</button>
              <button type="button" aria-pressed={fulfillment === "collection"} disabled={busy || locked} onClick={() => setFulfillment("collection")}>Collection</button>
            </div>
            {fulfillment === "delivery" ? (
              <fieldset disabled={busy || locked} className="min-w-0"><AddressSearch
                label="Delivery address"
                value={address}
                onChange={(value) => setDeliveryDraft({ address: value, destination: null })}
                onSelect={(place) => {
                  setDeliveryDraft({ address: place.address, destination: place });
                  setProfile({ location: { label: place.address, lat: place.lat, lng: place.lng } });
                }}
                placeholder="Choose your delivery address"
              /></fieldset>
            ) : (
              <p className="text-sm text-muted">You will collect from the merchant. Confirm their hours before you travel.</p>
            )}
          </section>

          <section className="card-surface p-6">
            <h2 className="text-xl mb-5">Price review</h2>

            {!cart.length ? (
              <div className="text-sm text-muted">
                <p>Your basket is empty.</p>
                <Link className="action-secondary mt-4" href="/explore">Browse merchants <ArrowUpRight size={15} /></Link>
              </div>
            ) : !fresh ? (
              <>
                <dl className="text-sm space-y-4">
                  <div className="flex justify-between">
                    <dt>Your items</dt>
                    <dd>{cart.length ? `${cart.length} line${cart.length > 1 ? "s" : ""}` : "No items selected"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Delivery and service fees</dt>
                    <dd className="text-muted">Quoted when you review</dd>
                  </div>
                </dl>
                <div className="status-note mt-6">
                  <ShieldCheck size={20} />
                  <span>
                    Your basket adds up to {formatZar(ownSubtotal)} at the listed prices. We check the current catalogue and your fulfillment details before showing a quote. Delivery uses a road route; the quoted total can differ.
                  </span>
                </div>
                <button className="action-primary w-full mt-4" disabled={busy || !canQuote || locked || uncertain} onClick={() => void quote()}>
                  {busy ? <><Loader2 size={17} className="animate-spin" /> Pricing your basket…</> : "Review the price"}
                </button>
                {fulfillment === "delivery" && !destination && (
                  <p className="text-xs text-muted mt-3">Choose a delivery address so we can price the trip.</p>
                )}
              </>
            ) : (
              <>
                <dl className="text-sm space-y-4">
                  {fresh.quote.items.map((item) => (
                    <div className="flex justify-between" key={item.productId}>
                      <dt>{item.quantity} × {item.name}</dt>
                      <dd>{money(item.unitCents * item.quantity)}</dd>
                    </div>
                  ))}
                  {typeof fresh.quote.deliveryCents === "number" && (
                    <div className="flex justify-between">
                      <dt>Delivery</dt>
                      <dd>{money(fresh.quote.deliveryCents)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-border pt-4">
                    <dt><strong>{fresh.quote.proposalOnly ? "Illustrative total" : fresh.quote.testMode === true ? "Test checkout total" : "Reviewed total"}</strong></dt>
                    <dd><strong>{money(fresh.quote.totalCents)}</strong></dd>
                  </div>
                </dl>
                <p className="text-xs text-muted mt-3">
                  From {fresh.quote.merchant}
                  {fresh.quote.indicativePricing && " · prices are indicative and not confirmed by this store"}
                  {fresh.quote.servedHot && fresh.quote.fulfillment === "delivery" && " · your basket has hot food, and it travels the same road as everything else"}
                </p>
                {fresh.quote.proposalOnly ? (
                  <div className="status-note mt-4" role="note"><ShieldCheck size={20} aria-hidden="true" /><span>{PILOT_PROPOSAL}. This quote is illustrative; ordering, payment and delivery are unavailable for this merchant.</span></div>
                ) : (
                  <>
                    {fresh.quote.testMode === true && <p className="text-sm mt-4" role="note">Pilot test checkout. Use test payment details; this is not a live purchase.</p>}
                    <button className="action-primary w-full mt-4" disabled={busy || uncertain || !recoveryReady} onClick={() => void placeAndPay()}>
                      {busy ? <><Loader2 size={17} className="animate-spin" /> Opening checkout…</> : bookingId ? "Retry payment" : fresh.quote.testMode === true ? `Continue to test checkout · ${money(fresh.quote.totalCents)}` : `Confirm request · ${money(fresh.quote.totalCents)}`}
                    </button>
                  </>
                )}
                <button className="action-secondary w-full mt-2" disabled={busy || locked || uncertain} onClick={() => setReview(null)}>Change something</button>
              </>
            )}

            {signIn && (
              <p role="alert" className="text-sm mt-4">
                <Link className="text-link" href={"/auth/sign-in?next=" + encodeURIComponent("/order?fulfillment=" + fulfillment)}>Sign in to review and place your order <ArrowUpRight size={15} /></Link>
              </p>
            )}
            {error && <p role="alert" className="text-sm text-danger mt-4">{error}</p>}
            <p className="text-xs text-muted mt-3">{fresh?.quote.proposalOnly ? "Review simulation only. No order will be submitted." : fresh?.quote.testMode ? "Test checkout does not charge real money." : "Nothing is charged until you approve a priced total."}</p>
          </section>

          <div className="flex flex-wrap gap-6">
            <Link href="/agent" className="text-link">Refine this with Noah <ArrowUpRight size={15} /></Link>
          </div>
        </div>
        <fieldset className="min-w-0" disabled={busy || locked || uncertain}><CartSummary reviewLink={false} /></fieldset>
      </div>
    </main>
  );
}

export default function OrderPage() {
  const owner = useSession(s => s.userId), ownerRole = useSession(s => s.role);
  return (
    <AppShell>
      <Suspense fallback={<div className="loading-page">Loading your basket…</div>}>
        <ReviewRequest key={`${owner}:${ownerRole}`} owner={owner} ownerRole={ownerRole} />
      </Suspense>
    </AppShell>
  );
}
