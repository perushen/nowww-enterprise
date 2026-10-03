"use client";

import { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";
import { PILOT_PROPOSAL } from "@/lib/pilot-proposal";

type Check = { id: string; label: string; ok: boolean; detail: string };
type Readiness = { ready: boolean; checks: Check[]; willHide: number; businessName: string };

/**
 * Switch a pilot proposal store live (lib/proposal-go-live.ts).
 *
 * Shows every readiness check as the server sees it, and asks for the store's
 * name to be typed before it will act: from that moment customers pay this
 * store, so the confirmation names the store rather than ticking a box.
 */
export function GoLivePanel({ vendorId, businessName, onDone }: { vendorId: string; businessName: string; onDone: () => void }) {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function check() {
    setBusy(true); setMessage(null);
    try {
      const res = await apiFetch(`/api/admin/go-live?vendorId=${encodeURIComponent(vendorId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Readiness could not be checked");
      setReadiness(data);
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Readiness could not be checked" });
    } finally { setBusy(false); }
  }

  async function switchLive() {
    setBusy(true); setMessage(null);
    try {
      const res = await apiFetch("/api/admin/go-live", { method: "POST", body: JSON.stringify({ vendorId, confirmName: typed }) });
      const data = await res.json();
      if (!res.ok) {
        if (Array.isArray(data.checks)) setReadiness((r) => (r ? { ...r, checks: data.checks, ready: false } : r));
        throw new Error(data.error || "The store was not switched live");
      }
      setMessage({ ok: true, text: `${data.businessName} is live.${data.hidden ? ` ${data.hidden} product${data.hidden === 1 ? " was" : "s were"} hidden until the owner confirms the price.` : ""}` });
      onDone();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "The store was not switched live" });
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
      <p className="font-semibold">{PILOT_PROPOSAL}</p>
      <p className="mt-1 text-xs text-muted">
        Switching it live keeps its listing and products, and from then on customers pay this store. Prices the owner
        has not confirmed are hidden, never sold.
      </p>
      {!readiness ? (
        <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => void check()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Check readiness to go live
        </Button>
      ) : (
        <>
          <ul className="mt-3 space-y-1.5" aria-label="Readiness to go live">
            {readiness.checks.map((c) => (
              <li key={c.id} className="flex gap-2 text-xs">
                {c.ok ? <Check size={14} className="mt-0.5 shrink-0 text-primary" aria-label="Done" /> : <X size={14} className="mt-0.5 shrink-0 text-danger" aria-label="Not yet" />}
                <span><strong>{c.label}.</strong> <span className="text-muted">{c.detail}</span></span>
              </li>
            ))}
          </ul>
          <label className="mt-3 block text-xs">
            <span className="text-muted">Type <strong>{businessName}</strong> to switch it live</span>
            <input className="input-field mt-1" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
          <div className="mt-2 flex gap-2">
            <Button size="sm" disabled={busy || !readiness.ready || typed.trim() !== businessName} onClick={() => void switchLive()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Switch live
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void check()}>Check again</Button>
          </div>
        </>
      )}
      {message && <p className={"mt-2 text-xs " + (message.ok ? "text-primary" : "text-danger")} role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </div>
  );
}
