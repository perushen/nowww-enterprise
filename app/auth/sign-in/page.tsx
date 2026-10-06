"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LoaderCircle, Mail, LockKeyhole } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { LogoHero } from "@/components/site/logo";
import styles from "@/components/auth/auth.module.css";
import { callbackErrorMessage } from "@/lib/auth/messages";
import { OAUTH_PROVIDERS, type OAuthProviderId } from "@/lib/auth/oauth";
import { safeNext } from "@/lib/auth/profile-validation";
import type { AuthAvailability } from "@/lib/auth/settings";

type Mode = "magic" | "password" | "signup" | "verify";
async function authRequest(path: string, body: object) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  return { response, data: await response.json() };
}
function SignInForm() {
  const router = useRouter(); const params = useSearchParams();
  const asked = params.get("next"); const next = asked === null ? null : safeNext(asked); const callbackError = params.get("error");
  const [config, setConfig] = useState<AuthAvailability | null>(null); const [configLoading, setConfigLoading] = useState(true);
  const [mode, setMode] = useState<Mode>("magic"); const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [token, setToken] = useState("");
  const [showPassword, setShowPassword] = useState(false); const [sentTo, setSentTo] = useState<string | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState<string | null>(() => callbackErrorMessage(callbackError)); const [resendIn, setResendIn] = useState(0);
  const emailReady = config?.configured === true && config.emailEnabled !== false;
  const providers = OAUTH_PROVIDERS.filter(p => config?.providers.includes(p.id));
  useEffect(() => {
    let active = true;
    fetch("/api/auth/config", { cache: "no-store", signal: AbortSignal.timeout(12_000) }).then(async r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(data => { if (active) setConfig(data); }).catch(() => { if (active) setError("We couldn't check sign-in. Refresh this page and try again."); }).finally(() => { if (active) setConfigLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (resendIn <= 0) return; const timer = window.setTimeout(() => setResendIn(n => Math.max(0, n - 1)), 1000); return () => window.clearTimeout(timer); }, [resendIn]);
  function changeMode(value: Mode) { setMode(value); setError(null); setSentTo(null); setToken(""); }
  async function federated(provider: OAuthProviderId) {
    if (loading) return; setLoading(true); setError(null);
    try { const { response, data } = await authRequest("/api/auth/oauth", { provider, next }); if (!response.ok || !data.url) throw new Error(data.error || "This sign-in method could not be opened."); window.location.assign(data.url); }
    catch (e) { setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "Sign-in took too long. Please try again."); setLoading(false); }
  }
  async function submit(event?: React.FormEvent, resend = false) {
    event?.preventDefault(); if (loading || ((mode === "magic" || resend) && resendIn > 0)) return; setLoading(true); setError(null);
    try {
      const address = (sentTo || email).trim().toLowerCase();
      const { response, data } = await authRequest("/api/auth/email", { action: resend ? "magic" : mode, email: address, name, password, token, next });
      if (data.retryAfterSeconds) setResendIn(Math.min(600, data.retryAfterSeconds));
      if (!response.ok) throw new Error(data.error || "Sign-in could not be completed.");
      if (data.destination) { router.replace(data.destination); router.refresh(); return; }
      if (data.sent) { setSentTo(address); setResendIn(60); setPassword(""); }
    } catch (e) { setError(e instanceof Error && !["TimeoutError", "AbortError"].includes(e.name) ? e.message : "Sign-in took too long. Please try again."); }
    finally { setLoading(false); }
  }
  const welcoming = mode !== "verify" && !sentTo && mode !== "signup";
  const title = mode === "verify" ? "Enter your email code." : sentTo ? "Check your inbox." : "Make yourself at home.";
  const subtitle = mode === "verify" ? "Use the code in your newest email. You can enter it in any browser." : sentTo ? "Use the link in your newest email to finish signing in." : mode === "signup" ? "A few details, and you're on your way." : "Sign in to pick up where you left off.";
  return <>
    {sentTo && <div className={styles.sentIcon}><Mail size={23} strokeWidth={1.5} /></div>}
    <span className={styles.kicker}>{sentTo ? "One more step" : "Your account"}</span><h1 className={`${styles.title}${welcoming ? ` ${styles.welcome}` : ""}`}>{welcoming ? <><span>Welcome to</span><LogoHero height={34} /></> : title}</h1><p className={styles.subtitle}>{subtitle}</p>
    {configLoading ? <p className={styles.quiet} role="status">Checking sign-in options…</p> : !config?.configured ? <div className={styles.notice} role="status">Sign-in is temporarily unavailable. Please try again shortly.</div> : config.emailEnabled === false ? <div className={styles.notice} role="status">Email sign-in is unavailable. Use an available sign-in option above.</div> : null}
    {!sentTo && mode !== "verify" && providers.length > 0 && <><div className={styles.providers} aria-label="Single sign-on">{providers.map(provider => <button key={provider.id} type="button" className={styles.provider} disabled={loading} onClick={() => void federated(provider.id)}><span className={styles.providerMark} aria-hidden="true">{provider.id === "twitter" ? "X" : provider.label[0]}</span>Continue with {provider.label}</button>)}</div><div className={styles.divider}>or use email</div></>}
    {!sentTo && mode !== "signup" && mode !== "verify" && emailReady && <div className={styles.tabs} aria-label="Email sign-in method"><button type="button" aria-pressed={mode === "magic"} disabled={loading} onClick={() => changeMode("magic")}>Email link</button><button type="button" aria-pressed={mode === "password"} disabled={loading} onClick={() => changeMode("password")}>Password</button></div>}
    <form className={styles.form} onSubmit={event => void submit(event)}>
      {!sentTo && mode === "signup" && <label className={styles.field} htmlFor="auth-name">Your name<input id="auth-name" className={styles.input} value={name} onChange={e => setName(e.target.value)} autoComplete="name" maxLength={100} required disabled={loading} placeholder="How should we call you?" /></label>}
      {!sentTo && mode !== "verify" && <label className={styles.field} htmlFor="auth-email">Email address<div className={styles.inputWrap}><Mail size={17} /><input id="auth-email" className={`${styles.input} ${styles.withIcon}`} type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} autoComplete="email" autoCapitalize="none" spellCheck={false} disabled={loading || !emailReady} placeholder="you@example.com" /></div></label>}
      {!sentTo && ["password", "signup"].includes(mode) && <label className={styles.field} htmlFor="auth-password">Password<div className={styles.inputWrap}><LockKeyhole size={17} /><input id="auth-password" className={`${styles.input} ${styles.withIcon} ${styles.password}`} type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} required minLength={mode === "signup" ? 8 : undefined} maxLength={128} autoComplete={mode === "signup" ? "new-password" : "current-password"} disabled={loading} placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} /><button type="button" className={styles.reveal} disabled={loading} onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>}
      {sentTo && <div className={styles.notice}><div className={styles.identity}>{sentTo}</div><span>Check your spam folder too. A new email replaces the previous link.</span></div>}
      {mode === "verify" && <label className={styles.field} htmlFor="auth-code">Sign-in code<input id="auth-code" className={styles.input} value={token} onChange={e => setToken(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" required minLength={6} maxLength={10} disabled={loading} placeholder="Code from your email" /></label>}
      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p>}
      {(!sentTo || mode === "verify") && <button className={styles.submit} type="submit" disabled={loading || !emailReady || (mode === "magic" && resendIn > 0)}>{loading ? <><LoaderCircle size={17} className={styles.spinner} /> Please wait…</> : <>{mode === "signup" ? "Create account" : mode === "password" ? "Sign in" : mode === "verify" ? "Verify and sign in" : resendIn > 0 ? `Try again in ${resendIn}s` : "Send sign-in link"}<ArrowRight size={17} /></>}</button>}
      {sentTo && <div className={styles.actions}><button type="button" className={styles.textButton} disabled={loading || resendIn > 0} onClick={() => void submit(undefined, true)}>{resendIn > 0 ? `Send a new email in ${resendIn}s` : "Send a new email"}</button>{mode !== "verify" && <button type="button" className={styles.textButton} disabled={loading} onClick={() => { setMode("verify"); setError(null); }}>My email has a code</button>}<button type="button" className={styles.textButton} disabled={loading} onClick={() => changeMode("magic")}>Use a different email</button></div>}
      {mode === "password" && !sentTo && <button type="button" className={styles.textButton} disabled={loading} onClick={() => changeMode("magic")}>Forgot your password? Use an email link.</button>}
    </form>
    {!sentTo && mode !== "verify" && emailReady && <p className={styles.switch}>{mode === "signup" ? <>Already have an account? <button type="button" disabled={loading} onClick={() => changeMode("magic")}>Sign in</button></> : config.signUpEnabled !== false ? <>New here? <button type="button" disabled={loading} onClick={() => changeMode("signup")}>Create an account</button></> : "Use the email connected to your account."}</p>}
    {mode === "verify" && <p className={styles.quiet}>Only enter a code if it appears in your email. Otherwise, use the sign-in link.</p>}
  </>;
}
function SignInEntry() {
  const params = useSearchParams();
  return <SignInForm key={`${params.get("next") || ""}:${params.get("error") || ""}`} />;
}
export default function SignInPage() { return <AuthFrame><Suspense fallback={<p className={styles.quiet} role="status">Loading sign-in…</p>}><SignInEntry /></Suspense></AuthFrame>; }
