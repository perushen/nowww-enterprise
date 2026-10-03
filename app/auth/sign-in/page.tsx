"use client";

import { authMessage, callbackErrorMessage } from "@/lib/auth/messages";
import { OAUTH_PROVIDERS, oauthErrorMessage, type OAuthProviderId } from "@/lib/auth/oauth";
import { safeNext } from "@/lib/auth/profile-validation";
import { useEffect, useState } from "react";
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
    callbackErrorMessage(params.get("error")),
  );
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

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
    // Asked for nowhere in particular, a merchant or a General goes to their own
    // console rather than the customer home, where nothing leads to it.
    const role = syncData?.user?.role;
    const destination = params.get("next") ? nextPath : role === "VENDOR" ? "/merchant" : role === "DRIVER" ? "/driver" : nextPath;
    return syncData.onboarded === true ? destination : "/profile?next=" + encodeURIComponent(destination);
  }

  async function federated(provider: OAuthProviderId) {
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const redirectTo = window.location.origin + "/api/auth/callback" + (params.get("next") ? "?next=" + encodeURIComponent(nextPath) : "");
      const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
      /**
       * The provider's own reason, not a single sentence covering all of them.
       * "This sign-in provider is unavailable" was true of a disabled provider,
       * a blocked pop-up and a rate limit alike, so it told a customer nothing
       * they could act on -- and it read as though sign-in itself were down,
       * when another provider or email would have worked.
       */
      if (error) {
        setError(oauthErrorMessage(provider, error));
        setLoading(false);
        return;
      }
      // On success the browser is navigating away, so `loading` is left set
      // deliberately: clearing it would flash an enabled button mid-redirect.
    } catch (e) {
      setError(oauthErrorMessage(provider, e));
      setLoading(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || (mode === "magic" && resendIn > 0)) return;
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
      /**
       * `via=email` marks the links we ask Supabase to email, so the callback
       * can tell an arriving magic link from an arriving OAuth code -- both
       * come back as `code` under PKCE and are otherwise indistinguishable.
       * It is evidence only; nothing is authorised by it.
       */
      const emailRedirectTo = `${window.location.origin}/api/auth/callback?${params.get("next") ? `next=${encodeURIComponent(redirectNext)}&` : ""}via=email`;

      // Passwordless magic link (recommended — works without existing password)
      if (mode === "magic") {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: email.trim().toLowerCase(),
          options: {
            emailRedirectTo,
            shouldCreateUser: true,
          },
        });
        if (otpError) {
          if (otpError.status === 429) setResendIn(60);
          throw otpError;
        }
        setResendIn(60);
        /**
         * "this browser", not "this device". The PKCE code verifier is stored
         * by the browser that asked for the link, so opening it in a different
         * one fails even on the same phone -- which is the usual case, because
         * a link tapped in a mail app opens in that app's own webview. Saying
         * "device" reads as satisfied by exactly the action that breaks it.
         */
        setInfo(
          `Magic link sent to ${email.trim().toLowerCase()}. Open it in this browser — if you tap it inside your email app it may open somewhere else and fail.`,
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
      setError(authMessage(err));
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

        {supabaseReady && (
          <div className="grid gap-3" aria-label="Single sign-on">
            {OAUTH_PROVIDERS.map((provider) => (
              <Button
                key={provider.id}
                disabled={loading}
                variant="outline"
                onClick={() => void federated(provider.id)}
              >
                Continue with {provider.label}
              </Button>
            ))}
            <p className="text-center text-sm text-muted">Or use your email below</p>
          </div>
        )}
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

          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {info && <p role="status" className="text-sm text-primary">{info}</p>}

          <Button type="submit" size="lg" className="w-full" disabled={loading || !supabaseReady || (mode === "magic" && resendIn > 0)}>
            {loading
              ? "Please wait…"
              : mode === "magic"
                ? resendIn > 0 ? `Send again in ${resendIn}s` : "Email magic link"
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
