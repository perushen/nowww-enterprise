"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiFetch, useSession } from "@/lib/store";
import type { NoahSupportDraft, NoahSupportReceipt } from "@/lib/noah/support-action-contract";
import styles from "./noah-conversation.module.css";

const categories = ["NO_DRIVER", "MERCHANT_ISSUE", "DELIVERY_ISSUE", "PAYMENT_ISSUE", "REFUND", "SAFETY", "LOST_ITEM", "INCORRECT_ORDER", "APP_PROBLEM", "OTHER"];
const pendingKey = (owner: string) => "nowww:noah-support-pending:" + owner;
const validId = (value: unknown): value is string => typeof value === "string" && /^noah_support_[a-f0-9]{64}$/.test(value);
function pending(owner: string) { return localStorage.getItem(pendingKey(owner)); }
function mark(owner: string, id?: string) {
  if (id) localStorage.setItem(pendingKey(owner), id); else localStorage.removeItem(pendingKey(owner));
  window.dispatchEvent(new Event("nowww-support-pending"));
}
function receipt(value: unknown): value is NoahSupportReceipt {
  if (!value || typeof value !== "object") return false;
  const row = value as NoahSupportReceipt;
  return validId(row.operationId) && /^NW-[23456789BCDFGHJKLMNPQRSTVWXYZ]{6}$/.test(row.reference) && typeof row.status === "string";
}

export function NoahSupportAction({ draft }: { draft: NoahSupportDraft }) {
  const owner = useSession(state => state.userId);
  if (owner && draft.ownerId !== owner) return <p>Start a new report for your current account.</p>;
  return owner ? <SupportReview key={owner + draft.operationId} owner={owner} initial={draft} /> : <p>Sign in to review this support report.</p>;
}

function SupportReview({ owner, initial }: { owner: string; initial: NoahSupportDraft }) {
  const [draft, setDraft] = useState(initial);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [result, setResult] = useState<NoahSupportReceipt>();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && owner === useSession.getState().userId;

  async function submit(confirm: boolean) {
    if (busy || !current()) return;
    setBusy(true); setNote("");
    let started = false;
    try {
      const original = pending(owner);
      if (original && original !== draft.operationId) { setNote("Another support submission needs checking below before you send a new report."); return; }
      if (confirm) {
        if (!reviewed || draft.expiresAt <= Date.now()) { setNote("This review expired. Review the report again before submitting."); return; }
        // Persist only an opaque ID, before any consequential HTTP request. The
        // report body and signed token are never written to browser storage.
        mark(owner, draft.operationId);
        if (pending(owner) !== draft.operationId) throw new Error("storage");
        setUnknown(true);
      }
      started = true;
      const response = await apiFetch("/api/agent/support", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15_000),
        body: JSON.stringify(confirm ? { operation: "confirm", token: draft.token, confirmed: true } : { operation: "prepare", args: { category: draft.category, subject: draft.subject, body: draft.body, ...(draft.bookingId ? { bookingId: draft.bookingId } : {}) } }),
      });
      const data = await response.json();
      if (!current()) return;
      if (!response.ok) {
        // A refusal of a later retry says nothing about an earlier request that
        // timed out. Keep its marker until an authoritative read finds it.
        if (confirm && data.outcome === "rejected" && !original) { if (pending(owner) === draft.operationId) mark(owner); setUnknown(false); }
        setNote(typeof data.error === "string" ? data.error : "Support could not confirm the result. Check the original submission below."); return;
      }
      if (confirm) {
        if (!receipt(data.receipt) || data.receipt.operationId !== draft.operationId) throw new Error("receipt");
        setResult(data.receipt); setUnknown(false);
        if (pending(owner) === draft.operationId) mark(owner);
      } else {
        if (!data.draft || !validId(data.draft.operationId) || typeof data.draft.token !== "string") throw new Error("draft");
        setDraft(data.draft); setReviewed(true); setNote("Check the exact report below. Confirm only when you are ready to send it.");
      }
    } catch {
      if (current()) setNote(confirm ? started ? "The result is unknown. Check the original submission below, or retry this exact report. Do not start another report." : "No new submission was sent. Browser storage must be available before continuing. Check Support for any earlier report." : "The review could not be prepared. Nothing was sent. Check your connection and try again.");
    } finally { if (current()) setBusy(false); }
  }

  if (result) return <section className={styles.recipeCard} aria-label="Support submission receipt"><h3>Support report received</h3><p role="status">Reference {result.reference} · {result.status.replaceAll("_", " ").toLowerCase()}</p><p>This opens a support case. It does not issue a refund or change your booking.</p><Link href="/support" className="action-secondary">Open support case history</Link></section>;
  const locked = reviewed || busy || unknown;
  return <section className={styles.recipeCard} aria-label="Review support report">
    <h3>{reviewed ? "Confirm your support report" : "Your support report draft"}</h3>
    <p className={styles.freshness}>Send this report to NOWWW support. No refund, cancellation or booking change is performed by this action.</p>
    <label className="grid gap-1">Category<select className="input-field" disabled={locked} value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })}>{categories.map(category => <option key={category} value={category}>{category.replaceAll("_", " ").toLowerCase()}</option>)}</select></label>
    <label className="grid gap-1">Summary<input className="input-field" maxLength={160} readOnly={locked} value={draft.subject} onChange={event => setDraft({ ...draft, subject: event.target.value })} /></label>
    <label className="grid gap-1">What happened<textarea className="input-field" rows={4} minLength={10} maxLength={4000} readOnly={locked} value={draft.body} onChange={event => setDraft({ ...draft, body: event.target.value })} /></label>
    <label className="grid gap-1">Order reference (optional)<input className="input-field" maxLength={100} readOnly={locked} value={draft.bookingId ?? ""} onChange={event => setDraft({ ...draft, bookingId: event.target.value.trim() || undefined })} /></label>
    {draft.category === "SAFETY" && <p role="note">NOWWW is not an emergency response service. If you are in immediate danger, call 112.</p>}
    {note && <p role="status">{note}</p>}
    <div className={styles.basketActions}>{reviewed ? <><button className="action-primary" type="button" disabled={busy} onClick={() => void submit(true)}>{busy ? "Submitting…" : unknown ? "Retry this exact submission" : "Confirm and send report"}</button><button className="action-secondary" type="button" disabled={busy || unknown} onClick={() => { setReviewed(false); setNote(""); }}>Edit report</button></> : <button className="action-primary" type="button" disabled={busy} onClick={() => void submit(false)}>{busy ? "Preparing review…" : "Review report"}</button>}</div>
  </section>;
}

export function NoahSupportRecovery() {
  const owner = useSession(state => state.userId);
  return owner ? <Recovery key={owner} owner={owner} /> : null;
}
function Recovery({ owner }: { owner: string }) {
  const [id, setId] = useState<string>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Storage events do not fire in the tab that writes. Re-check when its
  // conversation rerenders and when the founder returns to the tab.
  useEffect(() => {
    const refresh = () => { try { const value = pending(owner); setId(validId(value) ? value : undefined); } catch { /* No browser storage means submission fails closed. */ } };
    refresh(); window.addEventListener("focus", refresh); window.addEventListener("nowww-support-pending", refresh);
    return () => { window.removeEventListener("focus", refresh); window.removeEventListener("nowww-support-pending", refresh); };
  }, [owner]);
  async function check() {
    if (!id || busy || owner !== useSession.getState().userId) return;
    setBusy(true);
    try {
      const response = await apiFetch("/api/agent/support?operationId=" + encodeURIComponent(id), { cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const data = await response.json();
      if (owner !== useSession.getState().userId) return;
      if (response.ok && receipt(data.receipt) && data.receipt.operationId === id) {
        setNote(`Support received report ${data.receipt.reference}. Status: ${data.receipt.status.replaceAll("_", " ").toLowerCase()}.`);
        if (pending(owner) === id) localStorage.removeItem(pendingKey(owner));
      } else setNote("The original report is not confirmed yet. Check again or open Support before starting a new report.");
    } catch { if (owner === useSession.getState().userId) setNote("Could not check the original report. Reconnect and check again."); }
    finally { if (owner === useSession.getState().userId) setBusy(false); }
  }
  if (!id) return null;
  return <section className={styles.recipeCard} aria-label="Check previous support submission"><h3>Check your previous support submission</h3><p>A previous submission needs checking. This check does not send another report.</p>{note && <p role="status">{note}</p>}<button className="action-secondary" type="button" disabled={busy} onClick={() => void check()}>{busy ? "Checking…" : "Check original report"}</button><Link href="/support">Open Support</Link></section>;
}
