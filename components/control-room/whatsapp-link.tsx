"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { apiFetch } from "@/lib/store";

/**
 * Link WhatsApp, so Noah can take a Control Room request there.
 *
 * The code is shown to the signed-in person, who sends it to Noah. That is
 * what proves the person on WhatsApp holds this account; a code sent to the
 * number would only prove who holds the number today.
 */
type Status = { linked: boolean; numberEnding: string | null; expiresAt: string | null };

export function WhatsAppLink({ purpose = "help", canLink = true }: { purpose?: "help" | "shopping"; canLink?: boolean }) {
  const [signIn, setSignIn] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [issued, setIssued] = useState<{ message: string; expiresAt: string; whatsappUrl: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/whatsapp/link", { cache: "no-store" })
      .then((r) => { if (!cancelled && r.status === 401) setSignIn(true); if (!r.ok && r.status !== 401) throw new Error("Link status unavailable"); return r.json().then((b) => (r.ok ? b : null)); })
      .then((b) => { if (!cancelled && b) setStatus(b); })
      .catch(() => { if (!cancelled) setError("No connection."); });
    return () => { cancelled = true; };
  }, []);

  async function run(method: "POST" | "DELETE") {
    setBusy(true); setError("");
    try {
      const res = await apiFetch("/api/whatsapp/link", { method });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "That did not work.");
      if (method === "POST") setIssued(body); else { setStatus(body); setIssued(null); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  if (!canLink && !status?.linked) return null;

  return (
    <section className="help-card" aria-labelledby="verify-whatsapp">
      <h2 id="verify-whatsapp"><MessageCircle size={20} aria-hidden /> {purpose === "shopping" ? "Link WhatsApp" : "Ask for help on WhatsApp"} <span className="text-muted">(optional)</span></h2>
      <p>{purpose === "shopping" ? "Link your signed-in account once, then build your basket, review the total and confirm your order with Noah in WhatsApp. Card details stay on the payment provider’s secure checkout page." : "Link WhatsApp and Noah can take your Control Room request there. Send SOS, and you’ll get updates and can call the responder from the chat."}</p>
      {canLink && signIn && <Link className="action-primary" href={purpose === "shopping" ? "/auth/sign-in?next=%2Fwhatsapp" : "/auth/sign-in?next=%2Fcontrol-room"}>Sign in to link WhatsApp</Link>}
      {status?.linked && !issued && (
        <>
          <p role="status">Linked to the number ending {status.numberEnding}{status.expiresAt ? `, until ${new Date(status.expiresAt).toLocaleDateString("en-ZA")}` : ""}.</p>
          <div className="help-actions"><button type="button" className="action-secondary" disabled={busy} onClick={() => void run("DELETE")}>Unlink</button></div>
        </>
      )}
      {canLink && issued ? (
        <>
          <p>Send this message to NOWWW on WhatsApp within ten minutes:</p>
          <p className="help-status-line" style={{ fontFamily: "var(--font-mono, ui-monospace, monospace)" }}>{issued.message}</p>
          <div className="help-actions">
            {issued.whatsappUrl && <a className="action-primary" href={issued.whatsappUrl}>Open WhatsApp</a>}
            <button type="button" className="action-secondary" disabled={busy} onClick={() => void run("POST")}>New code</button>
          </div>
        </>
      ) : canLink && status && !status.linked && (
        <div className="help-actions"><button type="button" className="action-primary" disabled={busy} onClick={() => void run("POST")}>Link WhatsApp</button></div>
      )}
      {!status && !signIn && !error && <p role="status">Checking your account link…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
