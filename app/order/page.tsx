"use client";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { Suspense, useEffect, useState } from "react";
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

function ReviewRequest() {
  const search = useSearchParams();
  const fromNoahCash = search.get("from") === "noah-cash";
  const cart = useSession((s) => s.cart);
  const userId = useSession((s) => s.userId);
  const savedBudget = useSession((s) => s.cartSpendLimit);
  const spendLimit = cart.length ? savedBudget ?? undefined : undefined;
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

  type Review = { token: string; signature: string } & (
    { mode: "online"; quote: CommerceQuote } |
    { mode: "cash"; quote: Pick<CommerceQuote, "items" | "merchant" | "deliveryCents" | "totalCents" | "fulfillment" | "expiresAt" | "testMode" | "proposalOnly" | "indicativePricing" | "servedHot"> }
  );
  const [review, setReview] = useState<Review | null>(null);
  const [cashAvailable, setCashAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/checkout", { cache: "no-store", signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (!controller.signal.aborted) setCashAvailable(data?.cashLive === true); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signIn, setSignIn] = useState(false);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);

  const items = cart.map((line) => ({ productId: line.id, quantity: line.qty }));
  const ownSubtotal = cart.reduce((sum, line) => sum + line.price * line.qty, 0);

  // A quote describes one exact basket, fulfilment and address. Rather than
  // clearing it in an effect whenever any of those move, the quote carries the
  // signature it was priced for and is simply not used once that stops matching.
  // Nobody can approve a total that no longer describes what they are buying.
  const signature = JSON.stringify([userId, items, fulfillment, destination?.address, destination?.lat, destination?.lng, spendLimit]);
  const fresh = review && review.signature === signature ? review : null;

  async function quote(mode: "online" | "cash" = "online") {
    setBusy(true); setError(""); setSignIn(false); setReview(null);
    try {
      const res = await apiFetch(mode === "cash" ? "/api/checkout/cash-live/quote" : "/api/agent/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "cash" ? { action: "quote", items, destination, spendLimit } :
          { items, fulfillment, destination: fulfillment === "delivery" ? destination : undefined, spendLimit }),
      });
      const data = await res.json();
      if (res.status === 401) { setSignIn(true); return; }
      if (!res.ok) throw new Error(data.error || "Could not price this basket");
      setReview({ mode, quote: data.quote, token: data.token, signature });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not price this basket");
    } finally { setBusy(false); }
  }

  async function placeAndPay() {
    if (!fresh || fresh.quote.proposalOnly) return;
    setBusy(true); setError("");
    try {
      if (fresh.mode === "cash") {
        const res = await apiFetch("/api/checkout/cash-live/quote", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "confirm", token: fresh.token, totalCents: fresh.quote.totalCents, confirmed: true }),
        });
        const done = await res.json();
        if (!res.ok) throw new Error(done.error || "Cash order could not be verified.");
        if (typeof done.bookingId !== "string" || !/^cod_[a-f0-9-]{36}$/.test(done.bookingId)) {
          throw new Error("Cash order could not be verified. Try the same confirmation again.");
        }
        clearCart();
        window.location.assign(`/track/${encodeURIComponent(done.bookingId)}`);
        return;
      }
      const confirmRes = await apiFetch("/api/agent/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: fresh.token, confirmed: true }),
      });
      const confirmed = await confirmRes.json();
      if (!confirmRes.ok) throw new Error(confirmed.error || "Could not place this order");

      const payRes = await apiFetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: confirmed.bookingId }),
      });
      const payment = await payRes.json();
      if (!payRes.ok) throw new Error(payment.error || "Payment could not be opened");

      // Defensive handling if a merchant becomes proposal-only after quotation.
      // A demonstration response is never presented as a placed live order.
      if (payment.mode === "proposal") {
        setPreviewNotice(payment.notice || "This merchant is a pilot proposal. No card was charged and nothing will be delivered.");
        return;
      }
      if (typeof payment.url !== "string" || !payment.url) throw new Error("Payment could not be opened");
      clearCart();
      window.location.href = safeCheckoutUrl(payment.url, payment.provider);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not place this order");
    } finally { setBusy(false); }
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
        {fromNoahCash && cart.length > 0 && cashAvailable && <p role="status">Noah’s basket is ready to review. Choose your delivery address and request a fresh cash quote below. Nothing has been ordered.</p>}
        <div className="review-steps"><span>01 Choose</span><strong>02 Review</strong>{fresh?.quote.proposalOnly ? <span>{PILOT_PROPOSAL}</span> : <><span>03 Approve</span><span>04 Track</span></>}</div>
      </div>

      <div className="review-layout">
        <div className="space-y-6">
          <section className="card-surface p-6">
            <h2 className="text-xl mb-5">How would you like it?</h2>
            <div className="fulfilment-toggle mb-4" role="group" aria-label="Delivery or collection">
              <button type="button" aria-pressed={fulfillment === "delivery"} onClick={() => setFulfillment("delivery")}>Delivery</button>
              <button type="button" aria-pressed={fulfillment === "collection"} onClick={() => setFulfillment("collection")}>Collection</button>
            </div>
            {fulfillment === "delivery" ? (
              <AddressSearch
                label="Delivery address"
                value={address}
                onChange={(value) => setDeliveryDraft({ address: value, destination: null })}
                onSelect={(place) => {
                  setDeliveryDraft({ address: place.address, destination: place });
                  setProfile({ location: { label: place.address, lat: place.lat, lng: place.lng } });
                }}
                placeholder="Choose your delivery address"
              />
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
                {spendLimit && <div className="status-note mt-4">
                  <span>Shopping budget: {spendLimit.inclusive ? "At most" : "Under"} {money(spendLimit.maximumCents)} · {spendLimit.scope === "delivered" ? "including delivery" : "goods only"}</span>
                  <button type="button" className="action-secondary" disabled={busy} onClick={() => {setReview(null); setError(""); useSession.setState({cartSpendLimit:null});}}>Remove budget limit</button>
                </div>}
                <button className="action-primary w-full mt-4" disabled={busy || !canQuote} onClick={() => void quote()}>
                  {busy ? <><Loader2 size={17} className="animate-spin" /> Pricing your basket…</> : "Review the price"}
                </button>
                {cashAvailable && fulfillment === "delivery" && (
                  <button type="button" className="action-secondary w-full mt-2" disabled={busy || !canQuote} onClick={() => void quote("cash")}>
                    Review cash on delivery
                  </button>
                )}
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
                    <dt><strong>{fresh.quote.proposalOnly ? "Illustrative total" : fresh.mode === "cash" ? "Cash due at your door" : fresh.quote.testMode === true ? "Test checkout total" : "Reviewed total"}</strong></dt>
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
                    {fresh.mode === "cash" && <p className="text-sm mt-4" role="note">Nothing is charged now. The store must confirm your order before delivery.</p>}
                    {fresh.quote.testMode === true && <p className="text-sm mt-4" role="note">Pilot test checkout. Use test payment details; this is not a live purchase.</p>}
                    <button className="action-primary w-full mt-4" disabled={busy} onClick={() => void placeAndPay()}>
                      {busy ? <><Loader2 size={17} className="animate-spin" /> Confirming your choice…</> : fresh.mode === "cash" ? `Confirm order · pay ${money(fresh.quote.totalCents)} in cash on delivery` : fresh.quote.testMode === true ? `Continue to test checkout · ${money(fresh.quote.totalCents)}` : `Confirm request · ${money(fresh.quote.totalCents)}`}
                    </button>
                  </>
                )}
                <button className="action-secondary w-full mt-2" disabled={busy} onClick={() => setReview(null)}>Change something</button>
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
        <CartSummary reviewLink={false} />
      </div>
    </main>
  );
}

export default function OrderPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="loading-page">Loading your basket…</div>}>
        <ReviewRequest />
      </Suspense>
    </AppShell>
  );
}
