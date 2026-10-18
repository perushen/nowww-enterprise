"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, useSession } from "@/lib/store";
import { Button } from "@/components/ui/button";
type Line = { id: string; nameSnapshot: string; variantSnapshot: string | null; quantity: number; unitCents: number };
type Adjustment = { id: string; orderLineId: string; quantity: number; amountCents: number; reason: string; status: string; expiresAt: string };
type Data = { enabled: boolean; lines: Line[]; adjustments: Adjustment[]; customer: boolean };
function useReview(bookingId: string, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, [enabled]);
  const owner = useSession(state => state.userId);
  const [result, setResult] = useState<{ owner: string; bookingId: string; data: Data | null; error: string }>({ owner: "", bookingId: "", data: null, error: "" });
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!owner || !enabled) return;
    try {
      const response = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/partial-fulfilment`, { signal });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not update omitted-goods review");
      if (!signal?.aborted) setResult({ owner, bookingId, data, error: "" });
    } catch (error) { if (!signal?.aborted) setResult(previous => ({ owner, bookingId, data: previous.owner === owner && previous.bookingId === bookingId ? previous.data : null, error: error instanceof Error ? error.message : "Review updates unavailable" })); }
  }, [bookingId, owner, enabled]);
  useEffect(() => { if (!enabled) return; const controller = new AbortController(); void load(controller.signal); const timer = setInterval(() => void load(controller.signal), 10000); return () => { controller.abort(); clearInterval(timer); }; }, [load, enabled]);
  return { now, data: result.owner === owner && result.bookingId === bookingId ? result.data : null, error: result.owner === owner && result.bookingId === bookingId ? result.error : "", load };
}
const label = (line?: Line) => line ? `${line.nameSnapshot}${line.variantSnapshot ? ` (${line.variantSnapshot})` : ""}` : "Ordered goods";

export function PartialFulfilmentReview({ bookingId, merchant = false }: { bookingId: string; merchant?: boolean }) {
  const [opened, setOpened] = useState(false);
  const { data, error, load, now } = useReview(bookingId, !merchant || opened);
  const [lineId, setLineId] = useState(""), [quantity, setQuantity] = useState(1), [reason, setReason] = useState(""), [approved, setApproved] = useState<Record<string, boolean>>({}), [busy, setBusy] = useState(false), [actionError, setActionError] = useState("");
  async function send(body: object) {
    setBusy(true); setActionError("");
    try {
      const response = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/partial-fulfilment`, { method: "POST", body: JSON.stringify(body) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not record omitted-goods review");
      setOpened(false); setReason(""); await load();
    } catch (error) { setActionError(error instanceof Error ? error.message : "Could not record omitted-goods review"); }
    finally { setBusy(false); }
  }
  if (merchant && !opened) return <Button type="button" size="sm" variant="outline" onClick={() => setOpened(true)}>Review omitted goods</Button>;
  if (merchant && !data?.enabled) return <div className="text-xs text-muted">{error ? <p role="alert">{error}</p> : <p>{data ? "Partial fulfilment needs operator assistance. Contact support to resolve unavailable goods." : "Loading omitted-goods review…"}</p>}<button type="button" className="underline" onClick={() => setOpened(false)}>Close review</button></div>;
  if (!data?.enabled || !merchant && (!data.customer || !data.adjustments.length)) return null;
  return <section className="space-y-3 rounded-xl border border-foreground/10 p-4" aria-label="Omitted goods and refunds">
    <h2 className="font-semibold">{merchant ? "Omitted goods review" : "Review omitted goods and refund"}</h2>
    <p className="text-sm text-muted">The goods-only refund uses the original unit price. Delivery fees stay unchanged. At least one goods unit must still be fulfilled. Orders paid partly with credit need operator assistance.</p>
    {(error || actionError) && <p role="alert" className="text-sm text-warning">{actionError || error}</p>}
    {data.adjustments.map(adjustment => {
      const line = data.lines.find(line => line.id === adjustment.orderLineId), pending = adjustment.status === "PROPOSED" && Date.parse(adjustment.expiresAt) > now;
      return <div key={adjustment.id} className="space-y-2 rounded-lg border border-foreground/10 p-3">
        <p>Omit {adjustment.quantity} × {label(line)}; goods-only refund R {(adjustment.amountCents / 100).toFixed(2)}. Delivery fee unchanged.</p><p className="text-sm">Store reason: {adjustment.reason}</p>
        {!merchant && pending ? <><label className="flex gap-2 text-sm"><input type="checkbox" checked={approved[adjustment.id] || false} disabled={busy} onChange={event => setApproved(value => ({ ...value, [adjustment.id]: event.target.checked }))} />I approve this omitted quantity and goods-only refund, with delivery fees unchanged.</label><div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || !approved[adjustment.id]} onClick={() => void send({ action: "approve", adjustmentId: adjustment.id, confirmed: approved[adjustment.id] === true })}>Approve omitted goods</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void send({ action: "decline", adjustmentId: adjustment.id })}>Decline omission</Button></div></> : <p className="text-sm">{adjustment.status === "CONFIRMED" ? "Goods refund provider-verified and recorded. Prepare only the remaining goods." : ["APPROVED", "PENDING", "FAILED"].includes(adjustment.status) ? "Refund is not confirmed yet. The order stays held while an operator follows it up." : pending ? "Awaiting customer approval; do not omit these goods." : "This review was declined or expired. The order still needs resolution."}</p>}
      </div>;
    })}
    {merchant && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setOpened(value => !value)}>Propose omitted quantity</Button>}
    {merchant && opened && <form className="space-y-2" onSubmit={event => { event.preventDefault(); void send({ action: "propose", orderLineId: lineId, quantity, reason: reason.trim() }); }}>
      <select className="input-field" aria-label="Goods line to omit" required value={lineId} onChange={event => setLineId(event.target.value)}><option value="">Choose ordered line</option>{data.lines.map(line => <option key={line.id} value={line.id}>{line.quantity} × {label(line)}</option>)}</select>
      <input className="input-field" type="number" aria-label="Omitted quantity" min={1} max={20} step={1} value={quantity} onChange={event => setQuantity(Number(event.target.value))} required />
      <textarea className="input-field" aria-label="Reason for omitted goods" minLength={10} maxLength={1000} required value={reason} onChange={event => setReason(event.target.value)} placeholder="Why these units cannot be supplied" />
      <Button size="sm" disabled={busy || !lineId || !Number.isInteger(quantity) || quantity < 1 || reason.trim().length < 10} type="submit">Ask customer to review omission</Button>
    </form>}
  </section>;
}
