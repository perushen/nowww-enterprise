"use client";

import { safeNext } from "@/lib/auth/profile-validation";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/store";
import { LogoHero } from "@/components/site/logo";
import {
  createClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const nextPath = safeNext(params.get("next"));
  const setProfile = useSession((s) => s.setProfile);
  const supabaseReady = isSupabaseConfigured();
  const isAdminNext = nextPath.startsWith("/admin");

  const [mode, setMode] = useState<"signin" | "signup" | "magic">("magic");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(
    "",
  );
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") === "auth" ? "Authentication failed. Try again." : null,
  );
  const [info, setInfo] = useState<string | null>(null);

  async function applySession(opts: {
    email: string;
    name?: string;
    phone?: string;
  }) {
    const syncRes = await fetch("/api/auth/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: opts.name,
        email: opts.email,
        phone: opts.phone,
      }),
    }).catch(() => null);
    const syncData = syncRes ? await syncRes.json().catch(() => null) : null;

    if (!syncRes?.ok || !syncData?.user?.id) throw new Error("Could not load your account. Please try again.");

    setProfile({
      userId: syncData?.user?.id || "",
      name: syncData?.user?.name || opts.name || opts.email.split("@")[0],
      email: opts.email,
      phone: syncData?.user?.phone || opts.phone || "",
      role: syncData?.user?.role || "USER",
      city: syncData.user.address?.city || "",
      onboarded: syncData.onboarded === true,
    });
    return syncData.onboarded === true ? nextPath : "/profile?next=" + encodeURIComponent(nextPath);
  }

  async function federated(provider: "google" | "apple" | "sso") {
    setLoading(true); setError(null);
    try {
      const supabase=createClient();
      const redirectTo=window.location.origin+"/api/auth/callback?next="+encodeURIComponent(nextPath);
      if(provider === "sso") {
        const domain=email.trim().toLowerCase().split("@")[1];
        if(!domain || !domain.includes(".")) throw new Error("Enter your work email first.");
        const {data,error}=await supabase.auth.signInWithSSO({domain,options:{redirectTo}});
        if(error || !data?.url) throw new Error("Company sign-in is unavailable for this domain. Contact your administrator.");
        window.location.assign(data.url);
      } else {
        const {error}=await supabase.auth.signInWithOAuth({provider,options:{redirectTo}});
        if(error) throw new Error("This sign-in provider is unavailable. Please use email sign-in.");
      }
    }catch(e){setError(e instanceof Error?e.message:"Sign-in unavailable");setLoading(false);}
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);

    if (!supabaseReady) {
      setError("Sign-in is temporarily unavailable. Please try again later.");
      setLoading(false);
      return;
    }

    try {
      const supabase = createClient();
      const redirectNext = nextPath;
      const emailRedirectTo = `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(redirectNext)}`;

      // Passwordless magic link (recommended — works without existing password)
      if (mode === "magic") {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: email.trim().toLowerCase(),
          options: {
            emailRedirectTo,
            shouldCreateUser: true,
          },
        });
        if (otpError) throw otpError;
        setInfo(
          `Magic link sent to ${email.trim().toLowerCase()}. Open it on this device to finish signing in.`,
        );
        return;
      }

      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: { full_name: name, phone },
            emailRedirectTo,
          },
        });
        if (signUpError) throw signUpError;

        if (data.session) {
          const destination = await applySession({ email: email.trim().toLowerCase(), name, phone });
          router.push(destination);
          router.refresh();
          return;
        }

        setInfo(
          "Check your email to confirm your account (or use Magic link), then sign in.",
        );
        setMode("signin");
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signInError) throw signInError;

      const destination = await applySession({
        email: email.trim().toLowerCase(),
        name,
        phone,
      });
      router.push(destination);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auth failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-bg px-4">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <LogoHero
            className="mx-auto h-20 w-auto sm:h-24"
            width={320}
            height={100}
            priority
          />
          <h1 className="mt-6 text-2xl font-bold tracking-tight">
            {mode === "signup"
              ? "Create account"
              : mode === "magic"
                ? "Sign in with email"
                : "Sign in"}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {supabaseReady
              ? mode === "magic"
                ? "We'll email you a one-tap magic link — no password needed"
                : "Welcome back. Sign in to continue."
              : "Sign-in is temporarily unavailable. Please try again later."}
          </p>

        </div>

        {supabaseReady && (
          <div className="flex rounded-full border border-foreground/10 bg-foreground/[0.03] p-1 text-xs font-medium">
            {(
              [
                ["magic", "Magic link"],
                ["signin", "Password"],
                ["signup", "Sign up"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMode(id);
                  setError(null);
                  setInfo(null);
                }}
                className={
                  mode === id
                    ? "flex-1 rounded-full bg-primary px-3 py-2 text-primary-foreground"
                    : "flex-1 rounded-full px-3 py-2 text-muted transition hover:text-foreground"
                }
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {supabaseReady && <div className="grid gap-3" aria-label="Single sign-on"><Button disabled={loading} variant="outline" onClick={()=>void federated("google")}>Continue with Google</Button><Button disabled={loading} variant="outline" onClick={()=>void federated("apple")}>Continue with Apple</Button><p className="text-center text-sm text-muted">Or use your email below</p></div>}
        <form onSubmit={onSubmit} className="card-surface space-y-4 p-6">
          {(mode === "signup" || !supabaseReady) && (
            <label className="block space-y-2 text-sm">
              <span className="text-muted">Name</span>
              <input
                className="input-field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required={!supabaseReady || mode === "signup"}
                placeholder="Your full name"
              />
            </label>
          )}
          <label className="block space-y-2 text-sm">
            <span className="text-muted">Email</span>
            <input
              type="email"
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@email.com"
              autoComplete="email"
            />
          </label>

          {supabaseReady && mode !== "magic" && (
            <label className="block space-y-2 text-sm">
              <span className="text-muted">Password</span>
              <input
                type="password"
                className="input-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder="••••••••"
                autoComplete={
                  mode === "signup" ? "new-password" : "current-password"
                }
              />
            </label>
          )}
          {(mode === "signup" || !supabaseReady) && (
            <label className="block space-y-2 text-sm">
              <span className="text-muted">Phone</span>
              <input
                className="input-field"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+27 82 000 0000"
              />
            </label>
          )}

          {supabaseReady && <Button type="button" variant="outline" className="w-full" disabled={loading} onClick={()=>void federated("sso")}>Continue with company SSO</Button>}
          {error && <p className="text-sm text-danger">{error}</p>}
          {info && <p className="text-sm text-primary">{info}</p>}

          <Button type="submit" size="lg" className="w-full" disabled={loading || !supabaseReady}>
            {loading
              ? "Please wait…"
              : mode === "magic"
                ? "Email magic link"
                : mode === "signin"
                  ? "Sign in"
                  : "Create account"}
          </Button>
        </form>

        <p className="text-center text-sm text-muted">
          <Link href="/" className="text-primary hover:underline">
            Back to home
          </Link>
          {isAdminNext && (
            <>
              {" · "}
              <Link href="/join" className="text-primary hover:underline">
                Portals
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <AppShell><div id="main-content"><Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-bg text-muted">
          Loading…
        </div>
      }
    >
      <SignInForm />
    </Suspense></div></AppShell>
  );
}
