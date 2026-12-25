"use client";
import { confirmedBookingId } from "@/lib/web-checkout-review";
import { useConfirmationRecovery } from "@/lib/use-confirmation-recovery";
import { definiteInitialRejection } from "@/lib/confirmation-recovery";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AddressSearch } from "@/components/map/address-search";
import type { Place } from "@/lib/transport";
import { apiFetch, useSession } from "@/lib/store";
import type { CommerceProduct, CommerceQuote } from "@/lib/agent-commerce";
import { PILOT_PROPOSAL, PILOT_PROPOSAL_TAG, pilotProposalNote } from "@/lib/pilot-proposal";
type Line = CommerceProduct & { quantity: number };
class BasketRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}
const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
type BasketProps = { products: CommerceProduct[]; initialItems?: Array<{ productId: string; quantity: number }>; returnTo?: string };
export function CommerceBasket(props: BasketProps) {
  const owner = useSession(s => s.userId);
  return <AccountBasket key={owner || "guest"} {...props} owner={owner} />;
}
function AccountBasket({ products, initialItems = [], returnTo = "/agent", owner }: BasketProps & { owner: string }) {
  const legacyDraftKey = returnTo === "/agent" ? "noah-basket-draft" : `noah-basket-draft:${products[0]?.vendorId}:${returnTo}`;
  const draftKey = `${legacyDraftKey}:owner:${owner || "guest"}`;
  const recovery=useConfirmationRecovery(owner,"commerce");
  const pending = useRef<AbortController | null>(null), generation = useRef(0), active = useRef(true), busyRef = useRef(false);
  useEffect(() => {
    active.current = true;
    const invalidate = () => { generation.current++; pending.current?.abort(); pending.current = null; };
    const unsubscribe = useSession.subscribe((next, previous) => {
      if (next.userId !== previous.userId) { invalidate();busyRef.current=false;if(active.current){setBusy(false);setItems([]);setReview(null);setBookingId("");setConfirmed(false);} try { sessionStorage.removeItem(draftKey); sessionStorage.removeItem(legacyDraftKey); } catch { /* Storage may be unavailable. */ } }
    });
    return () => { active.current = false; invalidate(); unsubscribe(); };
  }, [draftKey, legacyDraftKey]);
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
  const uncertainConfirmation=recovery.blocked;
  const recoveryReady=recovery.ready;
  const recoveryQuoteId=recovery.quoteId;
  const [recoveredBooking, setRecoveredBooking] = useState("");
  useEffect(() => {
    try {
      // Legacy unowned drafts cannot cross an account boundary.
      sessionStorage.removeItem(legacyDraftKey);
      const raw = sessionStorage.getItem(draftKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      sessionStorage.removeItem(draftKey);
      if (saved.owner === owner && Array.isArray(saved.items)) {
        const restored: Array<{ id: string; quantity: number }> = saved.items.filter((p: { id?: string; quantity?: number }) => p && typeof p.id === "string" && Number.isInteger(p.quantity) && p.quantity! > 0 && p.quantity! <= 20);
        // Restore quantities only against this account's current catalogue.
        const fresh = restored.flatMap(item => {
          const product = products.find(product => product.id === item.id && !product.proposalOnly);
          return product ? [{ ...product, quantity: item.quantity }] : [];
        });
        queueMicrotask(() => { if (active.current && owner === useSession.getState().userId) setItems(fresh); });
      }
    } catch { /* Invalid browser drafts are discarded. */ }
  }, [draftKey, legacyDraftKey, owner, products]);
  const unique = [...new Map(products.map(p => [p.id,p])).values()];
  const total = items.reduce((sum,p) => sum + p.priceCents * p.quantity,0);
  // Said before anything is added to a basket, not at the end of the flow.
  const proposalMerchants = [...new Set(unique.filter(p => p.proposalOnly).map(p => p.merchant))];
  const anyIndicative = unique.some(p => !p.priceConfirmed);
  const basketHasHot = items.some(p => p.servedHot);
  function change(product: CommerceProduct, quantity: number) {
    if (!recoveryReady || busyRef.current || uncertainConfirmation || owner !== useSession.getState().userId) return;
    setError(""); setReview(null); setConfirmed(false); setBookingId("");
    if (items.length && items[0].vendorId !== product.vendorId) { setError("Finish or clear your current basket before choosing another merchant."); return; }
    setItems(previous => {
      const rest = previous.filter(p => p.id !== product.id);
      return quantity > 0 ? [...rest, { ...product, quantity: Math.min(quantity,20) }] : rest;
    });
  }
  type Operation = { revision: number; controller: AbortController };
  const current = (operation: Operation) => active.current && operation.revision === generation.current && owner === useSession.getState().userId && !operation.controller.signal.aborted;
  function begin(): Operation | null {
    if (!recoveryReady || busyRef.current || owner !== useSession.getState().userId) return null;
    const operation = { revision: ++generation.current, controller: new AbortController() };
    pending.current = operation.controller; busyRef.current = true; setBusy(true); setError("");
    return operation;
  }
  function finish(operation: Operation) {
    if (current(operation)) { pending.current = null; busyRef.current = false; setBusy(false); }
  }
  async function request(path: string, body: object, operation: Operation) {
    if (!current(operation)) throw new Error("Superseded request");
    const response = await apiFetch(path,{ method: "POST", redirect:"error", signal: AbortSignal.any([operation.controller.signal, AbortSignal.timeout(45000)]), body: JSON.stringify(body) });
    const data = await response.json();
    if (!current(operation)) throw new Error("Superseded request");
    if(path==="/api/agent/confirm")return {data,response};
    if (!response.ok) { if (response.status === 401) setSignIn(true); throw new BasketRequestError(data.error || "Please try again.", response.status, typeof data.code === "string" ? data.code : undefined); }
    return data;
  }
  async function quote() {
    if (uncertainConfirmation) return;
    const operation = begin(); if (!operation) return;
    setSignIn(false);
    try {
      const result = await request("/api/agent/quote", { items: items.map(p => ({ productId:p.id,quantity:p.quantity })), fulfillment, destination }, operation);
      if (current(operation)) { setReview(result); setConfirmed(false); }
    } catch(e) { if (current(operation)) setError(e instanceof Error ? e.message : "Could not review basket."); }
    finally { finish(operation); }
  }
  async function checkout() {
    if (!owner || !review || !confirmed || uncertainConfirmation) return;
    const operation = begin(); if (!operation) return;
    let confirmationPending = false;
    try {
      let result = { bookingId, paymentStatus: "UNPAID" };
      if (!bookingId) {
        // Persist only a non-sensitive quote identifier before any write. A
        // reload, another tab or an account round-trip must not create a new quote.
        await recovery.reserve(review.quote.id,()=>current(operation));
        if(!current(operation))return;
        confirmationPending = true;
        const receipt=await request("/api/agent/confirm", { token:review.token, confirmed:true }, operation);
        if(!receipt.response.ok){
          if(definiteInitialRejection(receipt.response,new URL("/api/agent/confirm",window.location.origin).href,receipt.data)){await recovery.reject(review.quote.id,()=>current(operation));confirmationPending=false;if(current(operation)){setReview(null);setConfirmed(false);}}
          throw new Error(receipt.data.error||"Could not place this order.");
        }
        const exact=confirmedBookingId(receipt.response,receipt.data,new URL("/api/agent/confirm",window.location.origin).href,"noah_"+review.quote.id);
        result={bookingId:exact,paymentStatus:receipt.data.paymentStatus};
      }
      if (!current(operation)) return;
      if (result.bookingId!=="noah_"+review.quote.id) throw new Error("Could not verify the original order. Check Orders before trying again.");
      const recovered=await recovery.recover(review.quote.id,()=>current(operation));
      if(!current(operation)||recovered!==result.bookingId)return;
      confirmationPending = false;
      setBookingId(result.bookingId);setRecoveredBooking(result.bookingId);setReview(null);setConfirmed(false);
      if (current(operation)) window.location.assign("/track/"+encodeURIComponent(result.bookingId));
    } catch(e) {
      if (current(operation)) {
        if (confirmationPending) setError("We couldn’t verify whether the order was created. Check Orders before trying again.");
        else setError(e instanceof Error ? e.message : "Checkout could not start. Check Orders for the current status.");
      }
    } finally { finish(operation); }
  }
  async function checkOriginalOrder() {
    if (!recoveryQuoteId) return;
    const operation = begin(); if (!operation) return;
    const expected = "noah_" + recoveryQuoteId;
    try {
      const recovered=await recovery.recover(recoveryQuoteId,()=>current(operation));
      if(!current(operation)||recovered!==expected)return;
       setBookingId(expected); setRecoveredBooking(expected); setReview(null); setConfirmed(false); setError("");
    } catch {
      if (current(operation)) setError("The original order could not be verified yet. Check Orders or try this check again. No new confirmation was sent.");
    } finally { finish(operation); }
  }
  if (!unique.length && !items.length && !uncertainConfirmation && !recoveryQuoteId && !recoveredBooking) return null;
  return <section className="noah-commerce" aria-label="Noah shopping basket">
    {uncertainConfirmation && <div className="status-note" role="status"><div><p>{recoveryQuoteId?"An original order needs checking before another confirmation. This reference stays on this browser if you reload.":"Order recovery is unavailable on this browser."}</p>{recoveryQuoteId && <button type="button" className="action-secondary" disabled={busy || !recoveryReady} onClick={() => void checkOriginalOrder()}>Check original order</button>} <Link href="/orders">Check your orders</Link></div></div>}
    {recoveredBooking && <p role="status">Your original order was found. <Link href={"/track/" + encodeURIComponent(recoveredBooking)}>View original order</Link>. No new payment has been started.</p>}
    <h3>From the catalogue</h3>
    <p className="text-sm text-muted">Listed prices · Delivery or collection</p>
    {!!proposalMerchants.length && <p role="note" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"><strong>{PILOT_PROPOSAL}.</strong> {proposalMerchants.map(pilotProposalNote).join(" ")}</p>}
    <div className="noah-product-list">{unique.map(product => <div key={product.id} className="noah-product"><div><strong>{product.name}</strong>{product.servedHot && <small className="text-warning"> Served hot</small>}<small>{product.merchant}</small><span>{money(product.priceCents)}{!product.priceConfirmed && <small className="text-muted"> indicative</small>}</span></div>{product.proposalOnly ? <small className="text-muted">{PILOT_PROPOSAL_TAG}</small> : <button type="button" className="action-secondary" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onClick={() => change(product,(items.find(i=>i.id===product.id)?.quantity || 0)+1)}>Add<span className="sr-only"> {product.name}</span></button>}</div>)}</div>
    {!!items.length && <div className="noah-basket"><h3>Your basket</h3><label className="block text-sm">How would you like it?<select className="input-field" disabled={!recoveryReady||busy||!!bookingId||uncertainConfirmation} value={fulfillment} onChange={e=>{setFulfillment(e.target.value as "delivery"|"collection");setReview(null);setConfirmed(false);}}><option value="delivery">Deliver to me</option><option value="collection">Collect from merchant</option></select></label>{fulfillment==="delivery"&&<fieldset className="m-0 border-0 p-0" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation}><AddressSearch label="Delivery address" value={address} onChange={v=>{if(busyRef.current || owner !== useSession.getState().userId)return;setAddress(v);setDestination(null);setReview(null);setConfirmed(false);}} onSelect={p=>{if(busyRef.current || owner !== useSession.getState().userId)return;setDestination(p);setReview(null);setConfirmed(false);}} placeholder="Choose your delivery address"/></fieldset>}{items.map(product => <div className="noah-product" key={product.id}><div><strong>{product.name}</strong><small>{money(product.priceCents * product.quantity)}</small></div><label className="text-sm">Qty<input className="input-field" type="number" aria-label={`Quantity for ${product.name}`} min={0} max={20} value={product.quantity} disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onChange={e=>change(product,Number(e.target.value))}/></label></div>)}<p><strong>Subtotal {money(total)}</strong>{anyIndicative && <small className="text-muted"> — indicative, not confirmed by the merchant</small>}</p>{basketHasHot && fulfillment === "delivery" && <p role="note" className="text-sm text-muted">Your basket has hot food. Review the delivery time before ordering — it is the driving time to your address, and hot food travels the same road as everything else.</p>}<button className="action-secondary" type="button" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onClick={()=>{setItems([]);setReview(null);setError("");}}>Clear basket</button>{" "}<button className="action-primary" type="button" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onClick={()=>void quote()}>{busy ? "Working…" : "Review order"}</button></div>}
    {review && <div className="noah-review"><h3>Review before checkout</h3><p>{review.quote.merchant} · {review.quote.fulfillment==="delivery"?"Delivery":"Collection"}</p>{review.quote.items.map(i=><p key={i.productId}>{i.quantity} × {i.name} <strong>{money(i.unitCents*i.quantity)}</strong></p>)}{review.quote.deliveryCents!=null&&<p>Delivery {money(review.quote.deliveryCents)} · {review.quote.dropoff?.address}</p>}<p><strong>Total {money(review.quote.totalCents)}</strong></p><p className="text-sm">{review.quote.fulfillment==="delivery"?"Delivery follows merchant preparation and driver assignment. Track every stage in Orders.":"No delivery is included. Confirm collection arrangements with the merchant."} The quote expires after 10 minutes; payment happens on the secure card checkout page. {review.quote.testMode?"Test fare and test payment mode.":""}</p><label className="noah-confirm"><input type="checkbox" checked={confirmed} disabled={!recoveryReady || busy || uncertainConfirmation} onChange={e=>setConfirmed(e.target.checked)}/>I have reviewed the items and total, and want to place this order.</label><button type="button" className="action-primary" disabled={!confirmed || busy || uncertainConfirmation || !recoveryReady} onClick={()=>void checkout()}>{busy ? "Confirming order…" : bookingId ? "Review payment" : `Place order · ${money(review.quote.totalCents)}`}</button></div>}
    {error && <div role="alert" className="message-error"><p>{error}</p>{signIn && <Link onClick={() => sessionStorage.setItem(draftKey, JSON.stringify({ owner, items: items.map(item => ({ id:item.id, quantity:item.quantity })) }))} href={`/auth/sign-in?next=${encodeURIComponent(returnTo)}`}>Sign in to continue</Link>}{bookingId && <Link href="/orders">{bookingId ? "Your order is saved. View it in Orders." : "Check your orders"}</Link>}</div>}
  </section>;
}

