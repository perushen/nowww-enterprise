"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { DocumentUpload } from "@/components/onboarding/document-upload";
import { OfficialCalls } from "@/components/control-room/official-calls";
import { WhatsAppLink } from "@/components/control-room/whatsapp-link";
import { apiFetch } from "@/lib/store";

/**
 * Becoming able to ask for Control Room help: prove who you are, and agree to
 * what the service is and is not.
 *
 * Done once, calmly, before it is needed. The official numbers are here too,
 * because somebody may arrive on this page in the middle of an emergency,
 * and none of this is between them and 10111.
 */
export function HelpVerify() {
  const [terms, setTerms] = useState<{ version: string; terms: string[] } | null>(null);
  const [state, setState] = useState<{ reason: string | null; eligible: boolean; identityVerified: boolean; termsAccepted: boolean } | null>(null);
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [t, s] = await Promise.all([
          apiFetch("/api/control-room/terms", { cache: "no-store" }).then((r) => r.json()),
          apiFetch("/api/control-room", { cache: "no-store" }).then((r) => r.json()),
        ]);
        if (!cancelled) { setTerms(t); setState(stateFrom(s)); }
      } catch {
        if (!cancelled) setMessage("No connection. This page needs a connection to verify you.");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function accept() {
    if (!terms) return;
    setBusy(true); setMessage("");
    try {
      const res = await apiFetch("/api/control-room/terms", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: terms.version }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "The terms could not be accepted.");
      const s = await apiFetch("/api/control-room", { cache: "no-store" }).then((r) => r.json());
      setState(stateFrom(s));
      setMessage("Accepted.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "The terms could not be accepted.");
    } finally {
      setBusy(false);
    }
  }

  const termsDone = Boolean(state?.termsAccepted);

  return (
    <div className="help-flow">
      <header className="page-intro">
        <span className="eyebrow">CONTROL ROOM</span>
        <h1>Get ready to ask for help</h1>
        <p>Two things, done once: show us who you are, and read what Control Room is.</p>
      </header>
      <OfficialCalls />

      {state?.eligible && (
        <>
          <section className="help-card" role="status">
            <h2><CheckCircle2 size={20} aria-hidden /> You’re ready</h2>
            <p>Your identity is confirmed and you’ve accepted the terms.</p>
            <div className="help-actions"><Link className="action-primary" href="/help">Go to Control Room</Link></div>
          </section>
          <WhatsAppLink />
        </>
      )}

      {state?.reason === "signed_out" && (
        <section className="help-card">
          <h2>Sign in first</h2>
          <div className="help-actions"><Link className="action-primary" href="/auth/sign-in?next=%2Fhelp%2Fverify">Sign in</Link></div>
        </section>
      )}

      {state && state.reason !== "signed_out" && !state.eligible && (
        <>
          <section className="help-card" aria-labelledby="verify-id">
            <h2 id="verify-id">1. Your identity</h2>
            <p>Upload your SA ID or passport, and a selfie holding the same ID. A NOWWW operator checks them. Responders never see them.</p>
            <DocumentUpload />
            {state.identityVerified
              ? <p role="status"><CheckCircle2 size={16} aria-hidden /> Confirmed by an operator.</p>
              : <p>After uploading, an operator confirms your identity. You’ll be able to ask for help as soon as they have.</p>}
          </section>

          <section className="help-card" aria-labelledby="verify-terms">
            <h2 id="verify-terms">2. What Control Room is</h2>
            {terms ? (
              <ul className="grid gap-2 pl-5 text-sm" style={{ listStyle: "disc" }}>
                {terms.terms.map((t) => <li key={t}>{t}</li>)}
              </ul>
            ) : <p>Loading…</p>}
            {termsDone ? <p role="status"><CheckCircle2 size={16} aria-hidden /> Accepted.</p> : (
              <>
                <label className="flex items-start gap-3 text-sm">
                  <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} className="mt-1 h-5 w-5" />
                  I have read these and understand NOWWW is not an emergency service.
                </label>
                <div className="help-actions">
                  <button type="button" className="action-primary" disabled={!read || busy || !terms} onClick={() => void accept()}>
                    {busy ? "Saving…" : "Accept"}
                  </button>
                </div>
              </>
            )}
          </section>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}

function stateFrom(s: { reason?: string | null; eligible?: boolean; identityVerified?: boolean; termsAccepted?: boolean }) {
  return {
    reason: s.reason ?? null,
    eligible: Boolean(s.eligible),
    identityVerified: Boolean(s.identityVerified),
    termsAccepted: Boolean(s.termsAccepted),
  };
}
