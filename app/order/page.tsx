"use client";
import { useConfirmationRecovery } from "@/lib/use-confirmation-recovery";
import { definiteInitialRejection } from "@/lib/confirmation-recovery";
import { confirmedBookingId } from "@/lib/web-checkout-review";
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

function ReviewRequest({owner}:{owner:string}) {
  const active=useRef(true),generation=useRef(0),confirming=useRef(false);
  useEffect(()=>{active.current=true;const unsubscribe=useSession.subscribe((next,prev)=>{if(next.userId!==prev.userId){generation.current++;confirming.current=false;if(active.current){setBusy(false);setReview(null);}}});return()=>{active.current=false;generation.current++;unsubscribe();};},[]);
  const recovery=useConfirmationRecovery(owner,"commerce");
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


  const items = cart.map((line) => ({ productId: line.id, quantity: line.qty }));
  const ownSubtotal = cart.reduce((sum, line) => sum + line.price * line.qty, 0);

  // A quote describes one exact basket, fulfilment and address. Rather than
  // clearing it in an effect whenever any of those move, the quote carries the
  // signature it was priced for and is simply not used once that stops matching.
  // Nobody can approve a total that no longer describes what they are buying.
  const signature = JSON.stringify([items, fulfillment, destination?.lat, destination?.lng]);
  const fresh = review && review.signature === signature ? review : null;

  async function quote() {
    if(recovery.blocked||confirming.current||busy)return;
    const run=generation.current;const current=()=>active.current&&run===generation.current&&useSession.getState().userId===owner;
    setBusy(true); setError(""); setSignIn(false);
    try {
      const res = await apiFetch("/api/agent/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, fulfillment, destination: fulfillment === "delivery" ? destination : undefined }),
      });
      const data = await res.json();
      if(!current())return;
      if (res.status === 401) { setSignIn(true); return; }
      if (!res.ok) throw new Error(data.error || "Could not price this basket");
      setReview({ quote: data.quote, token: data.token, signature });
    } catch (e) {
      if(current())setError(e instanceof Error ? e.message : "Could not price this basket");
    } finally { if(current())setBusy(false); }
  }

  async function placeAndPay() {
    if (recovery.blocked || !fresh || fresh.quote.proposalOnly || confirming.current || !owner || useSession.getState().userId!==owner) return;
    confirming.current=true;const run=generation.current;const current=()=>active.current&&run===generation.current&&useSession.getState().userId===owner;
    setBusy(true); setError("");
    try {
      await recovery.reserve(fresh.quote.id,current);
      if(!current())return;
      const path="/api/agent/confirm";
      const confirmRes = await apiFetch(path, {
        method: "POST",redirect:"error",signal:AbortSignal.timeout(45000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: fresh.token, confirmed: true }),
      });
      const confirmed = await confirmRes.json();
      if(!current())return;
      if (!confirmRes.ok) {
        if(definiteInitialRejection(confirmRes,new URL(path,window.location.origin).href,confirmed)){await recovery.reject(fresh.quote.id,current);if(current())setReview(null);}
        throw new Error(confirmed.error || "Could not place this order. Check Orders.");
      }
      const id=confirmedBookingId(confirmRes,confirmed,new URL(path,window.location.origin).href,"noah_"+fresh.quote.id);
      const recovered=await recovery.recover(fresh.quote.id,current);
      if(current()&&recovered===id){clearCart();window.location.assign("/track/"+encodeURIComponent(id));}
    } catch(e) {
      if(current())setError(e instanceof Error?e.message:"Could not verify the original order. Check Orders.");
    } finally {if(current()){confirming.current=false;setBusy(false);}}
  }

  async function checkOriginal(){
    if(!recovery.quoteId||busy||confirming.current)return;
    const run=generation.current;const current=()=>active.current&&run===generation.current&&useSession.getState().userId===owner;
    confirming.current=true;setBusy(true);setError("");
    try{const id=await recovery.recover(recovery.quoteId,current);if(current())window.location.assign("/track/"+encodeURIComponent(id));}
    catch{if(current())setError("The original order is not verified yet. No new confirmation was sent.");}
    finally{if(current()){confirming.current=false;setBusy(false);setReview(null);}}
  }
  const canQuote = cart.length > 0 && (fulfillment === "collection" || Boolean(destination));


  return (
    <main id="main-content" className="container-app pb-12">
      <div className="page-intro">
        <Link className="text-link" href="/explore"><ArrowLeft size={15} /> Back to exploring</Link>
        <h1>A moment to make it yours.</h1>
        <p>{fresh?.quote.proposalOnly ? "Review this pilot catalogue as a demonstration. It cannot create a live order." : "Review your items and delivery details before anything is placed."}</p>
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
            {recovery.blocked&&<div className="status-note" role="status"><div><p>{recovery.quoteId?"An original order needs checking before you can place another.":"Order recovery is unavailable on this browser."}</p>{recovery.quoteId&&<button type="button" className="action-secondary" disabled={busy} onClick={()=>void checkOriginal()}>Check original order</button>} <Link href="/orders">View Orders</Link></div></div>}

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
                <button className="action-primary w-full mt-4" disabled={recovery.blocked || busy || !canQuote} onClick={() => void quote()}>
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
                    <button className="action-primary w-full mt-4" disabled={recovery.blocked || busy} onClick={() => void placeAndPay()}>
                      {busy ? <><Loader2 size={17} className="animate-spin" /> Confirming order…</> : fresh.quote.testMode === true ? `Confirm test request · ${money(fresh.quote.totalCents)}` : `Confirm request · ${money(fresh.quote.totalCents)}`}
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
  const owner=useSession(s=>s.userId);
  return (
    <AppShell>
      <Suspense fallback={<div className="loading-page">Loading your basket…</div>}>
        <ReviewRequest owner={owner} key={owner}/>
      </Suspense>
    </AppShell>
  );
}
