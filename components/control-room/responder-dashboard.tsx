"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MapPin, Phone, PhoneOff } from "lucide-react";
import { CONTROL_ROOM_SERVICES, URGENCIES, isService, isUrgency } from "@/lib/control-room";
import { apiFetch } from "@/lib/store";

/**
 * A responder organisation's dashboard: what is waiting, what is theirs.
 *
 * Waiting requests show only what a responder needs to decide: the kind of
 * help, how urgent, the area and a rounded distance. The exact location
 * arrives only after accepting, and only for the organisation that accepted.
 * Every time it is opened, that is written to the request's timeline.
 */

type Waiting = {
  id: string; reference: string; service: string; urgency: string; distanceKm: number;
  area: string | null; submittedAt: string; safeToTalk: boolean; description: string | null;
};
type Mine = { id: string; reference: string; service: string; urgency: string; status: string; acceptedAt: string | null; place: string | null };
type Queue = { organisation: { name: string; regionLabel: string; services: string[] }; waiting: Waiting[]; mine: Mine[] };
type Detail = {
  id: string; reference: string; service: string; urgency: string; status: string; firstName: string;
  location: { lat: number; lng: number; accuracyM: number | null; place: string | null } | null;
  description: string | null; safeToTalk: boolean; canCall: boolean;
};

const POLL_MS = 5_000;

const serviceLabel = (id: string) => (isService(id) ? CONTROL_ROOM_SERVICES[id].label : id);
const urgencyLabel = (id: string) => (isUrgency(id) ? URGENCIES[id] : id);

function waited(since: string, now: number) {
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)} min ${s % 60}s`;
}

export function ResponderDashboard() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState<Detail | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/api/responder/queue", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) { setError(body.error || "Your queue could not be loaded."); setQueue(null); return; }
      setQueue(body); setError(""); setOffline(false); setNow(Date.now());
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), POLL_MS);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  async function act(label: string, path: string, init: RequestInit, after?: (body: Detail) => void) {
    setBusy(label); setNotice("");
    try {
      const res = await apiFetch(path, init);
      const body = await res.json();
      if (!res.ok) { setNotice(body.error || "That did not work."); return; }
      after?.(body);
      await load();
    } catch {
      setNotice("No connection. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  const accept = (id: string) => act(`accept:${id}`, `/api/responder/cases/${id}/accept`, { method: "POST" }, setOpen);
  const view = (id: string) => act(`view:${id}`, `/api/responder/cases/${id}`, { method: "GET" }, setOpen);
  const advance = (status: string) => open && act(status, `/api/responder/cases/${open.id}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, reason }),
  }, (body) => { setOpen(body.status === "CLOSED" ? null : body); if (body.status === "CLOSED") setReason(""); });
  const call = () => open && act("call", `/api/responder/cases/${open.id}/call`, { method: "POST" }, (body) => setNotice((body as unknown as { message: string }).message));

  if (error) {
    return (
      <section className="help-card" role="alert">
        <h1 className="help-status-line">Responder dashboard</h1>
        <p>{error}</p>
        <p>Responder organisations are onboarded by NOWWW. If yours has been, ask your manager to add the email you signed in with.</p>
      </section>
    );
  }
  if (!queue) return <p className="help-card" role="status"><Loader2 className="animate-spin" size={18} aria-hidden /> Loading your queue…</p>;

  const waitingCount = queue.waiting.length;
  return (
    <div className="help-flow" style={{ maxWidth: 880 }}>
      {/* The tab shows what is waiting, so a request is seen even with the dashboard behind another window. */}
      <title>{waitingCount ? `(${waitingCount}) Waiting · NOWWW Responder` : "NOWWW Responder"}</title>
      <header className="page-intro">
        <span className="eyebrow">RESPONDER · {queue.organisation.regionLabel.toUpperCase()}</span>
        <h1>{queue.organisation.name}</h1>
        <p>{queue.organisation.services.map(serviceLabel).join(" · ")}. Updates every few seconds.</p>
      </header>
      {offline && <p role="status" className="help-card">No connection. The queue below may be out of date.</p>}
      {notice && <p role="status" className="help-card">{notice}</p>}

      {open && (
        <section className="help-card" aria-labelledby="open-case">
          <span className="help-reference">{open.reference} · {urgencyLabel(open.urgency)}</span>
          <h2 id="open-case">{serviceLabel(open.service)} for {open.firstName || "the customer"}</h2>
          {open.location ? (
            <p>
              <MapPin size={16} aria-hidden /> {open.location.place ?? "Location shared"}
              {open.location.accuracyM ? ` (accurate to about ${Math.round(open.location.accuracyM)} m)` : ""}{" "}
              <a className="underline" target="_blank" rel="noreferrer"
                href={`https://maps.google.com/?q=${open.location.lat.toFixed(6)},${open.location.lng.toFixed(6)}`}>Open in Maps</a>
            </p>
          ) : <p>This request is finished; its location is no longer shown.</p>}
          {open.description && <p>“{open.description}”</p>}
          {open.canCall ? (
            <button type="button" className="action-primary help-call" disabled={busy !== null} onClick={() => void call()}>
              <Phone size={20} aria-hidden /> {busy === "call" ? "Calling…" : "Call the customer"}
            </button>
          ) : open.status !== "CLOSED" && (
            <p role="note"><PhoneOff size={16} aria-hidden /> The customer said it is not safe to talk. Do not call them.</p>
          )}
          <div className="help-actions">
            {open.status === "ACCEPTED" && <button type="button" className="action-primary" disabled={busy !== null} onClick={() => void advance("EN_ROUTE")}>On the way</button>}
            {["ACCEPTED", "EN_ROUTE"].includes(open.status) && <button type="button" className="action-primary" disabled={busy !== null} onClick={() => void advance("ARRIVED")}>Arrived</button>}
          </div>
          {["ACCEPTED", "EN_ROUTE", "ARRIVED"].includes(open.status) && (
            <label className="block text-sm">How was it resolved?
              <textarea className="input-field" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Required to close" />
              <button type="button" className="action-secondary mt-2" disabled={busy !== null || reason.trim().length < 3} onClick={() => void advance("CLOSED")}>Close request</button>
            </label>
          )}
        </section>
      )}

      <section aria-labelledby="waiting-title" className="grid gap-3">
        <h2 id="waiting-title" className="text-lg font-semibold">Waiting for a responder ({queue.waiting.length})</h2>
        {!queue.waiting.length && <p className="help-card">Nothing waiting in your area.</p>}
        {queue.waiting.map((w) => (
          <article key={w.id} className="help-card" data-urgency={w.urgency}>
            <span className="help-reference">{w.reference} · waiting {waited(w.submittedAt, now)}</span>
            <h3 className="text-lg font-semibold">{serviceLabel(w.service)} · {urgencyLabel(w.urgency)}</h3>
            <p>{w.area ?? "Area not named"} · {w.distanceKm < 1 ? "under 1 km" : `about ${w.distanceKm} km`} from your base</p>
            {w.description && <p>“{w.description}”</p>}
            {!w.safeToTalk && <p role="note"><PhoneOff size={16} aria-hidden /> Not safe to phone the customer.</p>}
            <div className="help-actions">
              <button type="button" className="action-primary" disabled={busy !== null} onClick={() => void accept(w.id)}>
                {busy === `accept:${w.id}` ? "Accepting…" : "Accept"}
              </button>
            </div>
          </article>
        ))}
      </section>

      <section aria-labelledby="mine-title" className="grid gap-3">
        <h2 id="mine-title" className="text-lg font-semibold">Yours ({queue.mine.length})</h2>
        {queue.mine.map((m) => (
          <button key={m.id} type="button" className="help-choice" onClick={() => void view(m.id)}>
            <b>{serviceLabel(m.service)} · {m.status.replace("_", " ").toLowerCase()}</b>
            <small>{m.reference}{m.place ? ` · ${m.place}` : ""}</small>
          </button>
        ))}
      </section>
    </div>
  );
}
