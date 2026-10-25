"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, useSession } from "@/lib/store";

type Review = { id: string; quoteId: string; requestedAt: string; customer: { name: string | null } };
type Queue = { items: Review[]; nextCursor: string | null; checkedAt: string };
const validId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(value);
function readQueue(value: unknown): Queue {
  if (!value || typeof value !== "object") throw new Error("The review queue could not be verified.");
  const row = value as Queue;
  if (!Array.isArray(row.items) || row.items.length > 100 || typeof row.checkedAt !== "string" || !Number.isFinite(Date.parse(row.checkedAt)) || row.nextCursor !== null && !validId(row.nextCursor)) throw new Error("The review queue could not be verified.");
  for (const item of row.items) {
    if (!item || !validId(item.id) || !validId(item.quoteId) || typeof item.requestedAt !== "string" || !Number.isFinite(Date.parse(item.requestedAt)) || !item.customer || item.customer.name !== null && typeof item.customer.name !== "string") throw new Error("The review queue could not be verified.");
  }
  return row;
}

export default function TransportRecoveryPage() {
  const owner = useSession(state => state.userId);
  const role = useSession(state => state.role);
  if (!owner) return <p role="alert" className="text-danger">Sign in with your operator account to review interrupted confirmations.</p>;
  return <OwnedReviews key={`${owner}:${role}`} owner={owner} role={role} />;
}

function OwnedReviews({ owner, role }: { owner: string; role: string }) {
  const active = useRef(true);
  const request = useRef<AbortController | null>(null);
  const current = useCallback(() => active.current && useSession.getState().userId === owner && useSession.getState().role === role, [owner, role]);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<Review | null>(null);
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [foundBooking, setFoundBooking] = useState("");

  const load = useCallback(async (cursor?: string) => {
    if (!current()) return;
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setSelected(null); setReason(""); setApproved(false); setError("");
    try {
      const response = await apiFetch(`/api/admin/transport-recovery${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
      if (!current() || controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) { setQueue(null); setFoundBooking(""); throw new Error("Your operator access could not be verified. Sign in again to view these requests."); }
      const data: unknown = await response.json();
      if (!current() || controller.signal.aborted) return;
      if (!response.ok) throw new Error("The review queue could not be loaded. Refresh before making a decision.");
      setQueue(readQueue(data));
    } catch (error) {
      if (current() && !controller.signal.aborted) { setQueue(null); setError(error instanceof Error ? error.message : "The review queue could not be loaded."); }
    } finally { if (current() && !controller.signal.aborted) setLoading(false); if (request.current === controller) request.current = null; }
  }, [current]);

  useEffect(() => {
    active.current = true;
    const timer = setTimeout(() => void load(), 0);
    return () => { active.current = false; clearTimeout(timer); request.current?.abort(); };
  }, [load]);

  async function resolve() {
    if (!current() || busy || loading || !selected || !approved || reason.trim().length < 10) return;
    const original = selected;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError(""); setNotice(""); setFoundBooking("");
    try {
      const response = await apiFetch("/api/admin/transport-recovery", { method: "POST", body: JSON.stringify({ requestId: original.id, reason: reason.trim(), confirmed: true }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
      if (!current() || controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) { setQueue(null); throw new Error("Your operator access could not be verified. Sign in again before reviewing a request."); }
      const data = await response.json();
      if (!current() || controller.signal.aborted) return;
      if (!response.ok || data.requestId !== original.id || data.quoteId !== original.quoteId) throw new Error("The decision could not be confirmed. Refresh the queue before taking another action.");
      if (data.state === "BOOKED" && data.booking?.id === `trip_${original.quoteId}` && ["RIDE", "DELIVERY"].includes(data.booking.type)) {
        setFoundBooking(data.booking.id); setNotice("The original trip exists. It has been kept unchanged; open it to review its status.");
      } else if (data.state === "DEFINITIVELY_NOT_CREATED" && validId(data.resolutionId) && typeof data.resolvedAt === "string" && Number.isFinite(Date.parse(data.resolvedAt))) {
        setNotice("The original confirmation is closed. A delayed copy can no longer create this trip. The customer can check the decision and review a fresh fare.");
      } else throw new Error("The decision could not be verified. Refresh the queue before taking another action.");
      setSelected(null); setApproved(false); setReason(""); await load();
    } catch (error) {
      if (current() && !controller.signal.aborted) { setError(error instanceof Error ? error.message : "The outcome is unknown. Refresh the queue before taking another action."); setSelected(null); setApproved(false); setReason(""); setQueue(null); }
    } finally { if (request.current === controller) request.current = null; if (current()) setBusy(false); }
  }

  return <div className="mx-auto max-w-4xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-3xl font-semibold tracking-tight">Interrupted confirmations</h1><p className="mt-2 max-w-2xl text-sm text-muted">Help a customer whose earlier ride or parcel request could not be confirmed. Existing trips are preserved. Closing an uncreated confirmation prevents a delayed copy from creating it later.</p></div>
      <button className="action-secondary" disabled={busy || loading} onClick={() => void load()}>Refresh queue</button>
    </header>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {notice && <p role="status" className="rounded-xl border border-border bg-surface p-4 text-sm">{notice}</p>}
    {foundBooking && <Link className="text-link" href={`/track/${foundBooking}`}>Open the original trip</Link>}
    {loading ? <p role="status" className="text-muted">Loading confirmation reviews…</p> : queue && <>
      <p className="text-xs text-muted">Checked {new Date(queue.checkedAt).toLocaleString("en-ZA")}. Refresh before acting on older information.</p>
      {queue.items.length === 0 ? <div className="card-surface p-6 text-muted">No interrupted confirmations are waiting for review.</div> : <ul className="space-y-3">{queue.items.map(item => <li key={item.id} className="card-surface min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{item.customer.name || "Customer"}</p><p className="break-all text-xs text-muted">Request {item.quoteId}</p><p className="mt-1 text-xs text-muted">Received {new Date(item.requestedAt).toLocaleString("en-ZA")}</p></div><button className="action-secondary" disabled={busy} onClick={() => { setSelected(item); setReason(""); setApproved(false); setError(""); setNotice(""); setFoundBooking(""); }}>Review request</button></div>
        {selected?.id === item.id && <div className="mt-4 space-y-4 border-t border-border pt-4">
          <p className="text-sm text-muted">The server will check again while recording this decision. If a trip exists, it will be returned without cancellation or payment changes.</p>
          <label className="block text-sm">Reason for this decision<textarea className="input-field mt-2 w-full" rows={3} minLength={10} maxLength={500} value={reason} disabled={busy} onChange={event => { setReason(event.target.value); setApproved(false); }} placeholder="Explain why this confirmation should be closed. Avoid unnecessary personal details." /></label>
          <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" checked={approved} disabled={busy} onChange={event => setApproved(event.target.checked)} /><span>I have reviewed this request and authorize closing its original confirmation only if no trip exists.</span></label>
          <button className="action-primary" disabled={busy || !approved || reason.trim().length < 10} onClick={() => void resolve()}>{busy ? "Checking and recording…" : "Check and close if uncreated"}</button>
        </div>}
      </li>)}</ul>}
      {queue.nextCursor && <button className="action-secondary" disabled={busy || loading} onClick={() => void load(queue.nextCursor!)}>Next requests</button>}
    </>}
    <div className="pt-4"><Link className="action-secondary" href="/admin/operations">Back to live operations</Link></div>
  </div>;
}
