"use client";
import { startTransition, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, LoaderCircle, Mail } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";
import styles from "@/components/auth/auth.module.css";
import { emailReturn, type EmailReturn } from "@/lib/auth/return";
import { callbackErrorMessage } from "@/lib/auth/messages";

export default function ConfirmEmailPage() {
  const initialReturn = useRef<EmailReturn | null>(null);
  const [pending, setPending] = useState<EmailReturn | null>(null); const [email, setEmail] = useState<string | null>(null);
  const [checking, setChecking] = useState(true); const [loading, setLoading] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const value = initialReturn.current ?? emailReturn(window.location.search, window.location.hash);
    initialReturn.current = value;
    // Strip credentials before any network call. Tokens stay in memory only.
    window.history.replaceState(null, "", "/auth/confirm");
    startTransition(() => {
      setPending(value);
      if (value.kind === "error") { setError(callbackErrorMessage(value.reason)); setChecking(false); }
      if (value.kind === "hash") setChecking(false);
    });
    if (value.kind === "error" || value.kind === "hash") return;
    let active = true;
    fetch("/api/auth/email-return", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...value, action: "inspect" }), signal: AbortSignal.timeout(20_000) })
      .then(async r => { const data = await r.json(); if (!r.ok) throw new Error(data.error); return data; }).then(data => { if (active) setEmail(data.email); })
      .catch(e => { if (active) setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "We couldn't check this link. Try again shortly."); }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);
  async function confirm() {
    if (loading || checking || !pending || pending.kind === "error") return; setLoading(true); setError(null);
    try { const response = await fetch("/api/auth/email-return", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...pending, action: "confirm" }), signal: AbortSignal.timeout(20_000) }); const data = await response.json(); if (!response.ok || !data.destination) throw new Error(data.error || "This sign-in could not be confirmed."); window.location.replace(data.destination); }
    catch (e) { setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "Sign-in took too long. Please try again."); setLoading(false); }
  }
  const canConfirm = pending?.kind === "hash" || (pending?.kind === "session" && email !== null);
  return <AuthFrame><div className={styles.sentIcon}><Mail size={23} strokeWidth={1.5} /></div><span className={styles.kicker}>Your email link</span><h1 className={styles.title}>A warm welcome back.</h1><p className={styles.subtitle}>Confirm that you want to sign in to NOWWW.</p>
    {checking && <p role="status" className={styles.quiet}>Checking your link…</p>}
    {email && <div className={styles.notice}><span className={styles.quiet}>You are signing in as</span><div className={styles.identity}>{email}</div><span className={styles.quiet}>Continue only if this is your email address.</span></div>}
    {error && <p role="alert" className={`${styles.notice} ${styles.error}`}>{error}</p>}
    {canConfirm && <button type="button" className={styles.submit} style={{ width: "100%", marginTop: 20 }} onClick={() => void confirm()} disabled={loading || checking}>{loading ? <><LoaderCircle size={17} className={styles.spinner} /> Signing in…</> : <>Finish signing in <ArrowRight size={17} /></>}</button>}
    <div className={styles.actions}><Link className={styles.textButton} href={"/auth/sign-in" + (pending && pending.kind !== "error" && pending.next !== null ? "?next=" + encodeURIComponent(pending.next) : "")}>Use another account or request a new link</Link></div>
  </AuthFrame>;
}
