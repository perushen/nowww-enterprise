"use client";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AddressSearch } from "@/components/map/address-search";
import type { Place } from "@/lib/transport";
import { apiFetch, useSession } from "@/lib/store";
import type { CommerceProduct, CommerceQuote } from "@/lib/agent-commerce";
import { NOAH_CASH_REVIEW_PATH, noahCashBudget, noahCashCapability, noahCashDraft } from "@/lib/noah-cash-draft";
import { PILOT_PROPOSAL, PILOT_PROPOSAL_TAG, pilotProposalNote } from "@/lib/pilot-proposal";
type Line = CommerceProduct & { quantity: number };
class BasketRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}
const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
type BasketProps = { products: CommerceProduct[]; initialItems?: Array<{ productId: string; quantity: number }>; returnTo?: string; allowCashDraft?: boolean };
export function CommerceBasket(props: BasketProps) {
  const owner = useSession(s => s.userId);
  return <AccountBasket key={owner || "guest"} {...props} owner={owner} />;
}
function AccountBasket({ products, initialItems = [], returnTo = "/agent", owner, allowCashDraft = false }: BasketProps & { owner: string }) {
  const router = useRouter();
  const role = useSession(s => s.role);
  const [cashAvailable, setCashAvailable] = useState(false);
  const [cashBudget, setCashBudget] = useState("");
  useEffect(() => {
    if (!allowCashDraft || !owner || role !== "USER" || returnTo !== "/agent") return;
    const controller = new AbortController();
    fetch("/api/checkout", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (!controller.signal.aborted) setCashAvailable(noahCashCapability(result)); })
      .catch(() => {});
    return () => controller.abort();
  }, [allowCashDraft, owner, role, returnTo]);
  const legacyDraftKey = returnTo === "/agent" ? "noah-basket-draft" : `noah-basket-draft:${products[0]?.vendorId}:${returnTo}`;
  const draftKey = `${legacyDraftKey}:owner:${owner || "guest"}`;
  const recoveryKey = `noah-order-recovery:${owner || "guest"}`;
  const pending = useRef<AbortController | null>(null), generation = useRef(0), active = useRef(true), busyRef = useRef(false);
  useEffect(() => {
    active.current = true;
    const invalidate = () => { generation.current++; pending.current?.abort(); pending.current = null; };
    const unsubscribe = useSession.subscribe((next, previous) => {
      if (next.userId !== previous.userId) { invalidate(); try { sessionStorage.removeItem(draftKey); sessionStorage.removeItem(legacyDraftKey); } catch { /* Storage may be unavailable. */ } }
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
  const [uncertainConfirmation, setUncertainConfirmation] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [recoveryQuoteId, setRecoveryQuoteId] = useState<string | null>(null);
  const [recoveredBooking, setRecoveredBooking] = useState("");
  useEffect(() => {
    let mounted = true;
    const restore = (retire = false) => {
      if (!mounted || owner !== useSession.getState().userId) return;
      if (retire) { generation.current++; pending.current?.abort(); busyRef.current = false; setBusy(false); setReview(null); setBookingId(""); }
      try {
        const raw = localStorage.getItem(recoveryKey);
        if (raw) {
          const saved = JSON.parse(raw);
          if (!saved || typeof saved.quoteId !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(saved.quoteId) || Object.keys(saved).some(key => key !== "quoteId")) throw new Error("Invalid recovery reference");
          setRecoveryQuoteId(saved.quoteId); setUncertainConfirmation(true);
        } else { setRecoveryQuoteId(null); setUncertainConfirmation(false); }
        setRecoveryReady(true);
      } catch { setUncertainConfirmation(true); setRecoveryReady(false); setError("Order recovery storage is unavailable. Check Orders before trying checkout on this browser."); }
    };
    const storage = (event: StorageEvent) => { if (event.key === recoveryKey) restore(true); };
    window.addEventListener("storage", storage);
    queueMicrotask(() => restore());
    return () => { mounted = false; window.removeEventListener("storage", storage); };
  }, [owner, recoveryKey]);
  function persistRecovery(quoteId: string) {
    if (!recoveryReady || !/^[a-zA-Z0-9_-]{1,160}$/.test(quoteId)) return false;
    try {
      if (localStorage.getItem(recoveryKey)) { setUncertainConfirmation(true); setError("An original order still needs checking before another confirmation."); return false; }
      const marker = JSON.stringify({ quoteId });
      localStorage.setItem(recoveryKey, marker);
      if (localStorage.getItem(recoveryKey) !== marker) throw new Error("Recovery reference was not saved");
      setRecoveryQuoteId(quoteId);
      return true;
    } catch { setRecoveryReady(false); setError("Checkout has not started: this browser could not save a recovery reference. Enable browser storage and reload before trying again."); return false; }
  }
  function clearRecovery(expectedQuoteId: string) {
    const raw = localStorage.getItem(recoveryKey);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved || saved.quoteId !== expectedQuoteId || Object.keys(saved).some(key => key !== "quoteId")) throw new Error("The recovery reference changed");
    localStorage.removeItem(recoveryKey);
    if (localStorage.getItem(recoveryKey)) throw new Error("Recovery reference was not cleared");
    setRecoveryQuoteId(null); setUncertainConfirmation(false);
  }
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
    const response = await apiFetch(path,{ method: "POST", signal: AbortSignal.any([operation.controller.signal, AbortSignal.timeout(45000)]), body: JSON.stringify(body) });
    const data = await response.json();
    if (!current(operation)) throw new Error("Superseded request");
    if (!response.ok) { if (response.status === 401) setSignIn(true); throw new BasketRequestError(data.error || "Please try again.", response.status, typeof data.code === "string" ? data.code : undefined); }
    return data;
  }
  const cashDraft = allowCashDraft && cashAvailable && owner && role === "USER" && returnTo === "/agent" && fulfillment === "delivery" && !bookingId && !recoveredBooking
    ? noahCashDraft(items) : null;
  function openCashReview() {
    if (!cashDraft || !recoveryReady || uncertainConfirmation || recoveryQuoteId || busyRef.current || !active.current) return;
    const limit = noahCashBudget(cashBudget);
    if (!limit) { setError("Enter the highest total you want to pay, including delivery."); return; }
    if (cashDraft.reduce((sum, row) => sum + Math.round(row.price * 100) * row.qty, 0) > limit.maximumCents) {
      setError("The listed items already exceed your delivery budget. Edit the basket or update the amount.");
      return;
    }
    const session = useSession.getState();
    if (session.userId !== owner || session.role !== "USER") return;
    if (session.cart.length || session.cartSpendLimit) {
      setError("Your existing shopping basket was not changed. Review or clear it before using this selection for cash delivery.");
      return;
    }
    try {
      // Recheck synchronously, since a separate tab may be confirming a card order.
      if (localStorage.getItem(recoveryKey)) {
        setUncertainConfirmation(true);
        setError("Check your original order before starting another checkout.");
        return;
      }
      useSession.setState({ cart: cashDraft, cartSpendLimit: limit, cartNotice: "Noah’s items are ready for a new cash delivery quote." });
      busyRef.current = true;
      setBusy(true);
      // This does not carry the online quote, address, consent or a booking ID.
      router.push(NOAH_CASH_REVIEW_PATH);
    } catch {
      busyRef.current = false;
      setBusy(false);
      setError("Could not open cash review. No order was placed. Check your shopping basket before retrying.");
    }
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
    if (!review || !confirmed || uncertainConfirmation) return;
    const operation = begin(); if (!operation) return;
    let confirmationPending = false;
    try {
      let result = { bookingId, paymentStatus: "UNPAID" };
      if (!bookingId) {
        // Persist only a non-sensitive quote identifier before any write. A
        // reload, another tab or an account round-trip must not create a new quote.
        if (!persistRecovery(review.quote.id)) return;
        confirmationPending = true;
        result = await request("/api/agent/confirm", { token:review.token, confirmed:true }, operation);
      }
      if (!current(operation)) return;
      if (typeof result.bookingId !== "string" || !result.bookingId.trim()) throw new Error("An order identifier was not returned. Check Orders before trying again.");
      confirmationPending = false;
      setBookingId(result.bookingId);
      if (result.paymentStatus === "PAID") { if (current(operation)) window.location.assign("/orders"); return; }
      const payment = await request("/api/checkout", { bookingId:result.bookingId, provider:"auto" }, operation);
      if (!current(operation)) return;
      const url = safeCheckoutUrl(payment.url, payment.provider);
      if (current(operation)) window.location.assign(url);
    } catch(e) {
      if (current(operation)) {
        if (confirmationPending && e instanceof BasketRequestError && ([400, 401, 403, 404, 422].includes(e.status) || (e.status === 409 && e.code === "confirmation_rejected"))) {
          try { clearRecovery(review.quote.id); setReview(null); setConfirmed(false); setError(e.message); }
          catch { setUncertainConfirmation(true); setError("Check Orders before trying again; the recovery reference could not be cleared."); }
        }
        else if (confirmationPending) { setUncertainConfirmation(true); setError("We couldn’t verify whether the order was created. Check Orders before trying again."); }
        else setError(e instanceof Error ? e.message : "Checkout could not start. Check Orders for the current status.");
      }
    } finally { finish(operation); }
  }
  async function checkOriginalOrder() {
    if (!recoveryQuoteId) return;
    const operation = begin(); if (!operation) return;
    const expected = "noah_" + recoveryQuoteId;
    try {
      const response = await apiFetch("/api/bookings/" + encodeURIComponent(expected), { cache: "no-store", signal: AbortSignal.any([operation.controller.signal, AbortSignal.timeout(15000)]) });
      const data = await response.json();
      if (!current(operation)) return;
      if (!response.ok || data.booking?.id !== expected || data.booking?.userId !== owner || !["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"].includes(data.booking?.status)) throw new Error("Original order is not verified yet");
      clearRecovery(recoveryQuoteId); setBookingId(expected); setRecoveredBooking(expected); setReview(null); setConfirmed(false); setError("");
    } catch {
      if (current(operation)) setError("The original order could not be verified yet. Check Orders or try this check again. No new confirmation was sent.");
    } finally { finish(operation); }
  }
  if (!unique.length && !items.length && !uncertainConfirmation && !recoveryQuoteId && !recoveredBooking) return null;
  return <section className="noah-commerce" aria-label="Noah shopping basket">
    {uncertainConfirmation && <div className="status-note" role="status"><div><p>An original order needs checking before another confirmation. This reference stays on this browser if you reload.</p>{recoveryQuoteId && <button type="button" className="action-secondary" disabled={busy || !recoveryReady} onClick={() => void checkOriginalOrder()}>Check original order</button>} <Link href="/orders">Check your orders</Link></div></div>}
    {recoveredBooking && <p role="status">Your original order was found. <Link href={"/track/" + encodeURIComponent(recoveredBooking)}>View original order</Link>. No new payment has been started.</p>}
    <h3>From the catalogue</h3>
    <p className="text-sm text-muted">Listed prices · Delivery or collection</p>
    {!!proposalMerchants.length && <p role="note" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"><strong>{PILOT_PROPOSAL}.</strong> {proposalMerchants.map(pilotProposalNote).join(" ")}</p>}
    <div className="noah-product-list">{unique.map(product => <div key={product.id} className="noah-product"><div><strong>{product.name}</strong>{product.servedHot && <small className="text-warning"> Served hot</small>}<small>{product.merchant}</small><span>{money(product.priceCents)}{!product.priceConfirmed && <small className="text-muted"> indicative</small>}</span></div>{product.proposalOnly ? <small className="text-muted">{PILOT_PROPOSAL_TAG}</small> : <button type="button" className="action-secondary" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onClick={() => change(product,(items.find(i=>i.id===product.id)?.quantity || 0)+1)}>Add<span className="sr-only"> {product.name}</span></button>}</div>)}</div>
    {!!items.length && <div className="noah-basket"><h3>Your basket</h3><label className="block text-sm">How would you like it?<select className="input-field" disabled={!recoveryReady||busy||!!bookingId||uncertainConfirmation} value={fulfillment} onChange={e=>{setFulfillment(e.target.value as "delivery"|"collection");setReview(null);setConfirmed(false);}}><option value="delivery">Deliver to me</option><option value="collection">Collect from merchant</option></select></label>{fulfillment==="delivery"&&<fieldset className="m-0 border-0 p-0" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation}><AddressSearch label="Delivery address" value={address} onChange={v=>{if(busyRef.current || owner !== useSession.getState().userId)return;setAddress(v);setDestination(null);setReview(null);setConfirmed(false);}} onSelect={p=>{if(busyRef.current || owner !== useSession.getState().userId)return;setDestination(p);setReview(null);setConfirmed(false);}} placeholder="Choose your delivery address"/></fieldset>}{items.map(product => <div className="noah-product" key={product.id}><div><strong>{product.name}</strong><small>{money(product.priceCents * product.quantity)}</small></div><label className="text-sm">Qty<input className="input-field" type="number" aria-label={`Quantity for ${product.name}`} min={0} max={20} value={product.quantity} disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onChange={e=>change(product,Number(e.target.value))}/></label></div>)}<p><strong>Subtotal {money(total)}</strong>{anyIndicative && <small className="text-muted"> — indicative, not confirmed by the merchant</small>}</p>{basketHasHot && fulfillment === "delivery" && <p role="note" className="text-sm text-muted">Your basket has hot food. Review the delivery time before ordering — it is the driving time to your address, and hot food travels the same road as everything else.</p>}<button className="action-secondary" type="button" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onClick={()=>{setItems([]);setReview(null);setError("");}}>Clear basket</button>{" "}<button className="action-primary" type="button" disabled={!recoveryReady || busy || !!bookingId || uncertainConfirmation} onClick={()=>void quote()}>{busy ? "Working…" : "Review order"}</button>{cashDraft && <fieldset className="mt-3 border-0 p-0" disabled={!recoveryReady || busy || uncertainConfirmation || Boolean(recoveryQuoteId)}><label className="block text-sm">Maximum including delivery (R)<input type="text" inputMode="decimal" maxLength={9} className="input-field block" value={cashBudget} onChange={event => setCashBudget(event.target.value)} /></label><button type="button" className="action-secondary mt-2" onClick={openCashReview}>Review cash on delivery</button> <small className="text-muted">Opens checkout for a fresh quote. No order is placed here.</small></fieldset>}</div>}
    {review && <div className="noah-review"><h3>Review before checkout</h3><p>{review.quote.merchant} · {review.quote.fulfillment==="delivery"?"Delivery":"Collection"}</p>{review.quote.items.map(i=><p key={i.productId}>{i.quantity} × {i.name} <strong>{money(i.unitCents*i.quantity)}</strong></p>)}{review.quote.deliveryCents!=null&&<p>Delivery {money(review.quote.deliveryCents)} · {review.quote.dropoff?.address}</p>}<p><strong>Total {money(review.quote.totalCents)}</strong></p><p className="text-sm">{review.quote.fulfillment==="delivery"?"Delivery follows merchant preparation and driver assignment. Track every stage in Orders.":"No delivery is included. Confirm collection arrangements with the merchant."} The quote expires after 10 minutes; payment happens on the secure card checkout page. {review.quote.testMode?"Test fare and test payment mode.":""}</p><label className="noah-confirm"><input type="checkbox" checked={confirmed} disabled={!recoveryReady || busy || uncertainConfirmation} onChange={e=>setConfirmed(e.target.checked)}/>I have reviewed the items and total, and want to place this order.</label><button type="button" className="action-primary" disabled={!confirmed || busy || uncertainConfirmation || !recoveryReady} onClick={()=>void checkout()}>{busy ? "Opening checkout…" : bookingId ? "Retry card checkout" : `Place order and pay ${money(review.quote.totalCents)}`}</button></div>}
    {error && <div role="alert" className="message-error"><p>{error}</p>{signIn && <Link onClick={() => sessionStorage.setItem(draftKey, JSON.stringify({ owner, items: items.map(item => ({ id:item.id, quantity:item.quantity })) }))} href={`/auth/sign-in?next=${encodeURIComponent(returnTo)}`}>Sign in to continue</Link>}{bookingId && <Link href="/orders">{bookingId ? "Your order is saved. View it in Orders." : "Check your orders"}</Link>}</div>}
  </section>;
}

