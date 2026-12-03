"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, useSession } from "@/lib/store";
import { Button } from "@/components/ui/button";

type Line = { id: string; productId: string | null; nameSnapshot: string; variantSnapshot: string | null; quantity: number; unitCents: number };
type Offer = { id: string; orderLineId: string; nameSnapshot: string; variantSnapshot: string | null; quantity: number; unitCents: number; currency: string; reason: string; state: string; expiresAt: string };
type Data = { lines: Line[]; offers: Offer[]; customer: boolean };
function useSubstitutions(bookingId: string, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, [enabled]);
  const identity = useSession(state => state.userId);
  const [result, setResult] = useState<{ owner: string; bookingId: string; data: Data | null; error: string }>({ owner: "", bookingId: "", data: null, error: "" });
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!identity || !enabled) return;
    try {
      const response = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/substitutions`, { signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update replacement review");
      if (!signal?.aborted) setResult({ owner: identity, bookingId, data, error: "" });
    } catch (error) {
      if (!signal?.aborted) setResult(previous => ({ owner: identity, bookingId, data: previous.owner === identity && previous.bookingId === bookingId ? previous.data : null, error: error instanceof Error ? error.message : "Replacement updates unavailable" }));
    }
  }, [bookingId, identity, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController(); void load(controller.signal);
    const timer = setInterval(() => void load(controller.signal), 10000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load, enabled]);
  return { now, data: result.owner === identity && result.bookingId === bookingId ? result.data : null, error: result.owner === identity && result.bookingId === bookingId ? result.error : "", load };
}
const label = (name: string, variant: string | null) => `${name}${variant ? ` (${variant})` : ""}`;

export function CustomerSubstitutionReview({ bookingId }: { bookingId: string }) {
  const { data, error, load, now } = useSubstitutions(bookingId);
  const [approved, setApproved] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState("");
  async function decide(offerId: string, action: "approve" | "decline") {
    setBusy(true); setActionError("");
    try {
      const response = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/substitutions`, { method: "POST", body: JSON.stringify({ offerId, action, confirmed: action === "approve" && approved[offerId] === true }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not record your decision");
      await load();
    } catch (error) { setActionError(error instanceof Error ? error.message : "Could not record your decision"); }
    finally { setBusy(false); }
  }
  if (!data?.customer || !data.offers.length) return null;
  return <section className="surface-panel space-y-3 p-5" aria-label="Review replacements">
    <h2 className="font-semibold">Review store replacements</h2>
    <p className="text-sm text-muted">The original paid basket stays on your receipt. Each replacement needs your explicit approval and has the same price and quantity. Different prices require a new reviewed quote and refund assistance.</p>
    {(error || actionError) && <p role="alert" className="text-sm text-warning">{actionError || error}</p>}
    {data.offers.map(offer => {
      const line = data.lines.find(line => line.id === offer.orderLineId), pending = offer.state === "PENDING" && Date.parse(offer.expiresAt) > now;
      return <div key={offer.id} className="space-y-2 rounded-xl border border-foreground/10 p-3">
        <p>{line ? `${line.quantity} × ${label(line.nameSnapshot, line.variantSnapshot)}` : "Ordered item"} → {offer.quantity} × {label(offer.nameSnapshot, offer.variantSnapshot)}</p>
        <p className="text-sm">Same item amount: R {(offer.unitCents * offer.quantity / 100).toFixed(2)}. Store reason: {offer.reason}</p>
        {pending ? <><p className="text-xs text-muted">Review expires {new Date(offer.expiresAt).toLocaleTimeString("en-ZA")}.</p><label className="flex gap-2 text-sm"><input type="checkbox" checked={approved[offer.id] || false} disabled={busy} onChange={event => setApproved(current => ({ ...current, [offer.id]: event.target.checked }))} />I approve this exact replacement SKU, quantity and unchanged price.</label><div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || !approved[offer.id]} onClick={() => void decide(offer.id, "approve")}>Approve replacement</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(offer.id, "decline")}>Keep original — decline</Button></div></> : <p className="text-sm">{offer.state === "APPROVED" ? "You approved this replacement." : offer.state === "DECLINED" ? "You declined this replacement; the store must resolve the order." : "This review expired. The store must offer a current option or resolve the order."}</p>}
      </div>;
    })}
  </section>;
}

export function MerchantSubstitutionReview({ bookingId, products }: { bookingId: string; products: Array<{ id: string; name: string; price: number; available: boolean; variantLabel?: string | null }> }) {
  const [opened, setOpened] = useState(false);
  const { data, error, load, now } = useSubstitutions(bookingId, opened);
  const [lineId, setLineId] = useState(""), [productId, setProductId] = useState(""), [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [actionError, setActionError] = useState("");
  const line = data?.lines.find(line => line.id === lineId);
  const choices = products.filter(product => product.available && product.id !== line?.productId && line && Math.round(product.price * 100) === line.unitCents);
  async function propose(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setActionError("");
    try {
      const response = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/substitutions`, { method: "POST", body: JSON.stringify({ action: "propose", orderLineId: lineId, replacementProductId: productId, reason: reason.trim() }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not offer replacement");
      setOpened(false); setReason(""); await load();
    } catch (error) { setActionError(error instanceof Error ? error.message : "Could not offer replacement"); }
    finally { setBusy(false); }
  }
  return <div className="w-full space-y-2">
    <Button type="button" size="sm" variant="outline" onClick={() => setOpened(value => !value)}>Offer same-price replacement</Button>
    {(error || actionError) && <p role="alert" className="text-xs text-warning">{actionError || error}</p>}
    {data?.offers.map(offer => <p key={offer.id} className="text-xs">Replacement: {offer.quantity} × {label(offer.nameSnapshot, offer.variantSnapshot)} — {offer.state === "APPROVED" ? "customer approved; prepare this SKU" : offer.state === "PENDING" && Date.parse(offer.expiresAt) > now ? "awaiting customer approval; do not substitute" : "declined or expired; offer another option or reject the order"}.</p>)}
    {opened && <form className="space-y-2" onSubmit={event => void propose(event)}>
      <p className="text-xs text-muted">Same merchant, same quantity and same price only. Do not prepare the replacement until approved. Different prices need a new customer-reviewed quote and operator refund assistance.</p>
      <select aria-label="Ordered item to replace" className="input-field" required value={lineId} onChange={event => { setLineId(event.target.value); setProductId(""); }}><option value="">Choose ordered item</option>{data?.lines.map(line => <option key={line.id} value={line.id}>{line.quantity} × {label(line.nameSnapshot, line.variantSnapshot)}</option>)}</select>
      <select aria-label="Same-price replacement SKU" className="input-field" required value={productId} onChange={event => setProductId(event.target.value)}><option value="">Choose same-price SKU</option>{choices.map(product => <option key={product.id} value={product.id}>{label(product.name, product.variantLabel ?? null)}</option>)}</select>
      <textarea aria-label="Reason for the replacement" className="input-field" required minLength={10} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} placeholder="Why this item needs replacing" />
      <Button size="sm" type="submit" disabled={busy || !lineId || !productId || reason.trim().length < 10}>Ask customer to review</Button>
    </form>}
  </div>;
}
