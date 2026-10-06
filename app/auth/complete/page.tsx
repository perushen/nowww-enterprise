"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";
import styles from "@/components/auth/auth.module.css";
import { useSession } from "@/lib/store";
import { safeNext } from "@/lib/auth/profile-validation";

function Complete() {
  const router = useRouter(); const params = useSearchParams(); const setProfile = useSession(s => s.setProfile);
  const asked = params.get("next"); const next = safeNext(asked); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(true); const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    fetch("/api/auth/sync", { method: "POST", signal: AbortSignal.timeout(15_000) }).then(async response => {
      const data = await response.json();
      if (!response.ok || !data.user?.id) throw new Error(response.status === 401 ? "Your session expired. Please sign in again." : data.error || "We couldn't load your account. Try again.");
      if (!active) return;
      setProfile({ userId: data.user.id, email: data.user.email, name: data.user.name, phone: data.user.phone?.startsWith("pending:") ? "" : data.user.phone || "", role: data.user.role, city: data.user.address?.city || "", onboarded: data.onboarded === true });
      const destination = asked ? next : data.user.role === "VENDOR" ? "/merchant" : data.user.role === "DRIVER" ? "/driver" : next;
      router.replace(data.onboarded ? destination : "/profile?next=" + encodeURIComponent(destination)); router.refresh();
    }).catch(e => { if (active) { setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "Your account took too long to load. Try again."); setLoading(false); } });
    return () => { active = false; };
  }, [asked, next, router, setProfile, attempt]);
  return <><span className={styles.kicker}>Your account</span><h1 className={styles.title}>{error ? "Let's get you settled." : "You're on your way."}</h1>
    {loading ? <p role="status" className={styles.subtitle}>Getting your account ready…</p> : <><p role="alert" className={`${styles.notice} ${styles.error}`}>{error}</p><button className={styles.submit} style={{ width: "100%" }} onClick={() => { setLoading(true); setError(null); setAttempt(n => n + 1); }} disabled={loading}><ArrowRight size={17} /> Try loading my account again</button><div className={styles.actions}><Link className={styles.textButton} href={"/auth/sign-in?next=" + encodeURIComponent(next)}>Return to sign in</Link><Link className={styles.textButton} href="/help">Get help with my account</Link></div></>}
  </>;
}
export default function CompletePage() { return <AuthFrame><Suspense fallback={<p className={styles.quiet}>Loading your account…</p>}><Complete /></Suspense></AuthFrame>; }
