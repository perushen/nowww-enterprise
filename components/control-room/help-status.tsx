"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Phone } from "lucide-react";
import { OfficialCalls } from "@/components/control-room/official-calls";
import { apiFetch } from "@/lib/store";

/**
 * A request for help, live, the way a trip is tracked.
 *
 * Every sentence comes from the server's `caseView`, which says only what has
 * actually happened: nothing reads "on the way" until a responder has said so,
 * and a request nobody has accepted in time says that, with the official
 * numbers leading the screen. Polled every five seconds while open.
 */

type HelpCase = {
  id: string; reference: string; service: string; status: string; state: string;
  line: string; officialFirst: boolean; responder: string | null; canCall: boolean;
  safeToTalk: boolean; place: string | null;
  submittedAt: string; acceptedAt: string | null; enRouteAt: string | null; arrivedAt: string | null; closedAt: string | null;
};

const POLL_MS = 5_000;
const OPEN = ["SUBMITTED", "ACCEPTED", "EN_ROUTE", "ARRIVED"];

export function HelpStatus({ id }: { id: string }) {
  const [c, setC] = useState<HelpCase | null>(null);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<"call" | "cancel" | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/control-room/cases/${encodeURIComponent(id)}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) { setError(body.error || "This request could not be loaded."); setSignedOut(res.status === 401); return; }
      setC(body); setError(""); setOffline(false);
    } catch {
      // Kept on screen as it last was, and said plainly, rather than blanked.
      setOffline(true);
    }
  }, [id]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), POLL_MS);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  async function call() {
    setBusy("call"); setNotice("");
    try {
      const res = await apiFetch(`/api/control-room/cases/${encodeURIComponent(id)}/call`, { method: "POST" });
      const body = await res.json();
      setNotice(res.ok ? body.message : body.error || "The call could not be placed.");
    } catch {
      setNotice("No connection. The call could not be placed. If anyone is in danger, use the numbers above.");
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    if (!window.confirm("Cancel this request? Responders will stop.")) return;
    setBusy("cancel"); setNotice("");
    try {
      const res = await apiFetch(`/api/control-room/cases/${encodeURIComponent(id)}/cancel`, { method: "POST" });
      const body = await res.json();
      if (res.ok) setC(body); else setNotice(body.error || "The request could not be cancelled.");
    } catch {
      setNotice("No connection. The request was not cancelled.");
    } finally {
      setBusy(null);
    }
  }

  const open = c ? OPEN.includes(c.status) : true;
  const steps = c ? [
    { label: "Sent to responders", done: true },
    { label: c.responder ? `${c.responder} accepted` : "A responder accepts", done: Boolean(c.acceptedAt) },
    { label: "On the way", done: Boolean(c.enRouteAt) },
    { label: "Arrived", done: Boolean(c.arrivedAt) },
  ] : [];

  return (
    <div className="help-flow">
      {c?.officialFirst && <OfficialCalls lead />}

      <section className="help-card" aria-live="polite" aria-labelledby="help-status">
        {/* No reference to show once the request has failed to load: "Loading…" there would never end. */}
        {(c || !error) && <span className="help-reference">{c?.reference ?? "Loading…"}</span>}
        <h1 id="help-status" className="help-status-line">
          {c ? c.line : error || <><Loader2 className="animate-spin" size={20} aria-hidden /> Loading your request…</>}
        </h1>
        {!c && signedOut && (
          <div className="help-actions">
            <Link className="action-primary" href={`/auth/sign-in?next=${encodeURIComponent(`/help/${id}`)}`}>Sign in</Link>
          </div>
        )}
        {offline && <p role="status">No connection. This shows the request as it was when last checked.</p>}
        {c && <ol className="help-steps">{steps.map((s) => <li key={s.label} data-done={s.done}>{s.label}</li>)}</ol>}
        {c?.place && <p>Where: {c.place}</p>}

        {c && open && (
          <div className="help-actions">
            {c.canCall && (
              <button type="button" className="action-primary help-call" disabled={busy !== null} onClick={() => void call()}>
                <Phone size={20} aria-hidden /> {busy === "call" ? "Calling…" : `Call ${c.responder ?? "the responder"}`}
              </button>
            )}
            {["SUBMITTED", "ACCEPTED", "EN_ROUTE"].includes(c.status) && (
              <button type="button" className="action-secondary" disabled={busy !== null} onClick={() => void cancel()}>
                {busy === "cancel" ? "Cancelling…" : "Cancel — false alarm"}
              </button>
            )}
          </div>
        )}
        {c && !c.canCall && c.status === "SUBMITTED" && (
          <p>You can call the responder here once one accepts. Your number stays private.</p>
        )}
        {notice && <p role="status">{notice}</p>}
        {c && !open && <div className="help-actions"><Link className="action-secondary" href="/help">Back to Control Room</Link></div>}
      </section>

      {!c?.officialFirst && <OfficialCalls />}
    </div>
  );
}
