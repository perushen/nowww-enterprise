"use client";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AddressSearch } from "@/components/map/address-search";
import type { Place } from "@/lib/transport";
import { apiFetch } from "@/lib/store";
import type { CommerceProduct, CommerceQuote } from "@/lib/agent-commerce";
import { PILOT_PROPOSAL, PILOT_PROPOSAL_TAG, pilotProposalNote } from "@/lib/pilot-proposal";
import { loadSharedCart, saveSharedCart, assertSharedCatalogue } from "@/lib/client-cart";
import type { CartState } from "@/lib/commerce-cart";
import type { NoahConstraints } from "@/lib/noah-constraints";
type Line = CommerceProduct & { quantity: number };
const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
export function CommerceBasket({ products, initialItems = [], returnTo = "/agent", constraints }: { products: CommerceProduct[]; initialItems?: Array<{ productId: string; quantity: number }>; returnTo?: string; constraints?: NoahConstraints }) {
  const shared = useRef<CartState | null>(null);
  const unavailable = useRef(false);
  const productsRef = useRef(products);
  useEffect(() => { productsRef.current = products; }, [products]);
  const draftKey = returnTo === "/agent" ? "noah-basket-draft" : `noah-basket-draft:${products[0]?.vendorId}:${returnTo}`;
  const [fulfillment,setFulfillment]=useState<"delivery"|"collection">("delivery");
  const [address,setAddress]=useState("");
  const [destination,setDestination]=useState<Place|null>(null);
  const [items, setItems] = useState<Line[]>(() => initialItems.flatMap(item => {
    const product = products.find(product => product.id === item.productId && !product.proposalOnly);
    return product && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 20 ? [{ ...product, quantity: item.quantity }] : [];
  }));
  const [review, setReview] = useState<{ quote: CommerceQuote; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signIn, setSignIn] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [bookingId, setBookingId] = useState("");
  useEffect(() => {
    let active = true;
    void loadSharedCart().then(loaded => {
      if (!active || !loaded || shared.current) return;
      shared.current = loaded.cart;
      try { assertSharedCatalogue(loaded); } catch (error) { unavailable.current = true; throw error; }
      if (loaded.cart.items.length) setItems(loaded.cart.items.flatMap(item => {
        const product = loaded.products.find(p => p.id === item.productId);
        const inScope = returnTo === "/agent" || productsRef.current.some(p => p.id === item.productId);
        return product && inScope ? [{ ...product, quantity: item.quantity }] : [];
      }));
    }).catch(error => { if (active) setError(error instanceof Error ? error.message : "Your shared basket could not load."); });
    return () => { active = false; };
  }, [returnTo]);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      sessionStorage.removeItem(draftKey);
      if (Array.isArray(saved)) {
        const restored = saved.filter(p => p && typeof p.id === "string" && typeof p.name === "string" && Number.isInteger(p.quantity) && p.quantity > 0 && p.quantity <= 20);
        // A handoff never restores a stale price or a different merchant's draft.
        const fresh = returnTo === "/agent" ? restored : restored.flatMap(item => {
          const product = products.find(product => product.id === item.id && !product.proposalOnly);
          return product ? [{ ...product, quantity: item.quantity }] : [];
        });
        queueMicrotask(() => setItems(fresh));
      }
    } catch { /* Invalid browser drafts are discarded. */ }
  }, [draftKey, products, returnTo]);
  const unique = [...new Map(products.map(p => [p.id,p])).values()];
  const total = items.reduce((sum,p) => sum + p.priceCents * p.quantity,0);
  // Said before anything is added to a basket, not at the end of the flow.
  const proposalMerchants = [...new Set(unique.filter(p => p.proposalOnly).map(p => p.merchant))];
  const anyIndicative = unique.some(p => !p.priceConfirmed);
  const basketHasHot = items.some(p => p.servedHot);
  async function persistItems(next: Line[], reset = false) {
    if (unavailable.current && !reset) throw new Error("A saved item is unavailable. Nothing was removed. Review the complete plan or clear the shared basket before continuing.");
    if (!shared.current) {
      const loaded = await loadSharedCart();
      if (!loaded) return; // A signed-out draft is restored after sign-in and revalidated.
      if (loaded.cart.items.length) throw new Error("Your shared basket already has items. Reload and review it before making changes.");
      shared.current = loaded.cart;
    }
    const scope = new Set(products.map(p => p.id));
    const rest = returnTo === "/agent" ? [] : shared.current.items.filter(i => !scope.has(i.productId));
    shared.current = await saveSharedCart(shared.current.version, [...rest, ...next.map(p => ({ productId: p.id, quantity: p.quantity }))], constraints, reset);
    unavailable.current = false;
  }
  async function change(product: CommerceProduct, quantity: number) {
    setError(""); setReview(null); setConfirmed(false); setBookingId("");
    if (items.length && items[0].vendorId !== product.vendorId) { setError("Finish or clear your current basket before choosing another merchant."); return; }
    const rest = items.filter(p => p.id !== product.id);
    const next = quantity > 0 ? [...rest, { ...product, quantity: Math.min(quantity,20) }] : rest;
    setBusy(true);
    try { await persistItems(next); setItems(next); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not save your basket. Reload it."); }
    finally { setBusy(false); }
  }
  async function request(path: string, body: object) {
    const response = await apiFetch(path,{ method: "POST", body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) { if (response.status === 401) setSignIn(true); throw new Error(data.error || "Please try again."); }
    return data;
  }
  async function quote() {
    setBusy(true); setError(""); setSignIn(false);
    try { await persistItems(items); setReview(await request("/api/agent/quote",{ items: items.map(p => ({ productId:p.id,quantity:p.quantity })), cartVersion: shared.current?.version, fulfillment, destination })); setConfirmed(false); }
    catch(e) { setError(e instanceof Error ? e.message : "Could not review basket."); }
    finally { setBusy(false); }
  }
  async function clear() {
    setBusy(true);
    try { await persistItems([], returnTo === "/agent"); setItems([]); setReview(null); setError(""); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not clear your shared basket."); }
    finally { setBusy(false); }
  }
  async function checkout() {
    if (!review || !confirmed || busy) return;
    setBusy(true); setError("");
    try {
      const result = bookingId ? { bookingId, paymentStatus: "UNPAID" } : await request("/api/agent/confirm",{ token:review.token, confirmed:true });
      setBookingId(result.bookingId);
      if (result.paymentStatus === "PAID") { window.location.assign("/orders"); return; }
      const payment = await request("/api/checkout",{ bookingId:result.bookingId, provider:"auto" });
      const url = safeCheckoutUrl(payment.url, payment.provider);
      window.location.assign(url);
    } catch(e) { setError(e instanceof Error ? e.message : "Checkout could not start."); }
    finally { setBusy(false); }
  }
  if (!unique.length && !items.length) return null;
  return <section className="noah-commerce" aria-label="Noah shopping basket">
    <h3>From the catalogue</h3>
    <p className="text-sm text-muted">Listed prices · Delivery or collection</p>
    {!!proposalMerchants.length && <p role="note" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"><strong>{PILOT_PROPOSAL}.</strong> {proposalMerchants.map(pilotProposalNote).join(" ")}</p>}
    <div className="noah-product-list">{unique.map(product => <div key={product.id} className="noah-product"><div><strong>{product.name}</strong>{product.servedHot && <small className="text-warning"> Served hot</small>}<small>{product.merchant}</small><span>{money(product.priceCents)}{!product.priceConfirmed && <small className="text-muted"> indicative</small>}</span></div>{product.proposalOnly ? <small className="text-muted">{PILOT_PROPOSAL_TAG}</small> : <button type="button" className="action-secondary" disabled={busy || !!bookingId} onClick={() => change(product,(items.find(i=>i.id===product.id)?.quantity || 0)+1)}>Add<span className="sr-only"> {product.name}</span></button>}</div>)}</div>
    {!!items.length && <div className="noah-basket"><h3>Your basket</h3><label className="block text-sm">How would you like it?<select className="input-field" disabled={busy||!!bookingId} value={fulfillment} onChange={e=>{setFulfillment(e.target.value as "delivery"|"collection");setReview(null);setConfirmed(false);}}><option value="delivery">Deliver to me</option><option value="collection">Collect from merchant</option></select></label>{fulfillment==="delivery"&&<AddressSearch label="Delivery address" value={address} onChange={v=>{setAddress(v);setDestination(null);setReview(null);setConfirmed(false);}} onSelect={p=>{setDestination(p);setReview(null);setConfirmed(false);}} placeholder="Choose your delivery address"/>}{items.map(product => <div className="noah-product" key={product.id}><div><strong>{product.name}</strong><small>{money(product.priceCents * product.quantity)}</small></div><label className="text-sm">Qty<input className="input-field" type="number" aria-label={`Quantity for ${product.name}`} min={0} max={20} value={product.quantity} disabled={busy || !!bookingId} onChange={e=>change(product,Number(e.target.value))}/></label></div>)}<p><strong>Subtotal {money(total)}</strong>{anyIndicative && <small className="text-muted"> — indicative, not confirmed by the merchant</small>}</p>{basketHasHot && fulfillment === "delivery" && <p role="note" className="text-sm text-muted">Your basket has hot food. Review the delivery time before ordering — it is the driving time to your address, and hot food travels the same road as everything else.</p>}<button className="action-secondary" type="button" disabled={busy || !!bookingId} onClick={()=>void clear()}>Clear basket</button>{" "}<button className="action-primary" type="button" disabled={busy || !!bookingId} onClick={()=>void quote()}>{busy ? "Working…" : "Review order"}</button></div>}
    {review && <div className="noah-review"><h3>Review before checkout</h3><p>{review.quote.merchant} · {review.quote.fulfillment==="delivery"?"Delivery":"Collection"}</p>{review.quote.items.map(i=><p key={i.productId}>{i.quantity} × {i.name} <strong>{money(i.unitCents*i.quantity)}</strong></p>)}{review.quote.deliveryCents!=null&&<p>Delivery {money(review.quote.deliveryCents)} · {review.quote.dropoff?.address}</p>}<p><strong>Total {money(review.quote.totalCents)}</strong></p><p className="text-sm">{review.quote.fulfillment==="delivery"?"Delivery follows merchant preparation and driver assignment. Track every stage in Orders.":"No delivery is included. Confirm collection arrangements with the merchant."} The quote expires after 10 minutes; payment happens on the secure card checkout page. {review.quote.testMode?"Test fare and test payment mode.":""}</p><label className="noah-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I have reviewed the items and total, and want to place this order.</label><button type="button" className="action-primary" disabled={!confirmed || busy} onClick={()=>void checkout()}>{busy ? "Opening checkout…" : bookingId ? "Retry card checkout" : `Place order and pay ${money(review.quote.totalCents)}`}</button></div>}
    {error && <div role="alert" className="message-error"><p>{error}</p>{signIn && <Link onClick={() => sessionStorage.setItem(draftKey, JSON.stringify(items))} href={`/auth/sign-in?next=${encodeURIComponent(returnTo)}`}>Sign in to continue</Link>}{bookingId && <Link href="/orders">Your order is saved. View it in Orders.</Link>}</div>}
  </section>;
}

