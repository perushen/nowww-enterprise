"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";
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
  const nextPath = params.get("next") || "/";
  const setProfile = useSession((s) => s.setProfile);
  const supabaseReady = isSupabaseConfigured();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") === "auth" ? "Authentication failed. Try again." : null,
  );
  const [info, setInfo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);

    // Demo local session when Supabase env is missing
    if (!supabaseReady) {
      setProfile({ name: name || email.split("@")[0], email, phone, city: "Durban" });
      router.push(nextPath.startsWith("/") ? nextPath : "/");
      router.refresh();
      return;
    }

    try {
      const supabase = createClient();

      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: name, phone },
            emailRedirectTo: `${window.location.origin}/api/auth/callback`,
          },
        });
        if (signUpError) throw signUpError;

        if (data.session) {
          const syncRes = await fetch("/api/auth/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, email, phone }),
          }).catch(() => null);
          const syncData = syncRes
            ? await syncRes.json().catch(() => null)
            : null;
          setProfile({
            userId: syncData?.user?.id || "",
            name: syncData?.user?.name || name,
            email,
            phone: syncData?.user?.phone || phone,
            role: syncData?.user?.role || "USER",
            city: "Durban",
            onboarded: true,
          });
          router.push(nextPath.startsWith("/") ? nextPath : "/");
          router.refresh();
          return;
        }

        setInfo("Check your email to confirm your account, then sign in.");
        setMode("signin");
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInError) throw signInError;

      const syncRes = await fetch("/api/auth/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, phone }),
      }).catch(() => null);
      const syncData = syncRes ? await syncRes.json().catch(() => null) : null;

      setProfile({
        userId: syncData?.user?.id || "",
        name: syncData?.user?.name || name || email.split("@")[0],
        email,
        phone: syncData?.user?.phone || phone,
        role: syncData?.user?.role || "USER",
        city: "Durban",
        onboarded: true,
      });

      router.push(nextPath.startsWith("/") ? nextPath : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auth failed");
    } finally {
      setLoading(false);
    }
  }

  async function signInWithGoogle() {
    if (!supabaseReady) {
      setError("Add Supabase env vars to enable Google sign-in.");
      return;
    }
    setLoading(true);
    try {
      const supabase = createClient();
      const redirectNext = nextPath.startsWith("/") ? nextPath : "/";
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(redirectNext)}`,
        },
      });
      if (oauthError) throw oauthError;
    } catch (err) {
      setError(err instanceof Error ? err.message : "OAuth failed");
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
            {mode === "signin" ? "Sign in" : "Create account"}
          </h1>
          <p className="mt-2 text-sm text-gray-400">
            {supabaseReady
              ? "Secure auth powered by Supabase"
              : "Demo mode: local session (add Supabase keys for real auth)"}
          </p>
          {nextPath.startsWith("/admin") && (
            <p className="mt-3 rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-xs leading-relaxed text-primary">
              Enterprise admin requires a Supabase account whose email is listed
              in <span className="font-semibold">ADMIN_EMAILS</span> (default{" "}
              <span className="font-mono">admin@nowww.app</span>). After sign-in
              you&apos;ll land on the ops console.
            </p>
          )}
        </div>

        <form onSubmit={onSubmit} className="card-surface space-y-4 p-6">
          {(mode === "signup" || !supabaseReady) && (
            <label className="block space-y-2 text-sm">
              <span className="text-gray-400">Name</span>
              <input
                className="input-field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required={!supabaseReady || mode === "signup"}
                placeholder="Thabo Mokoena"
              />
            </label>
          )}
          <label className="block space-y-2 text-sm">
            <span className="text-gray-400">Email</span>
            <input
              type="email"
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@email.com"
            />
          </label>
          {supabaseReady && (
            <label className="block space-y-2 text-sm">
              <span className="text-gray-400">Password</span>
              <input
                type="password"
                className="input-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder="••••••••"
              />
            </label>
          )}
          {(mode === "signup" || !supabaseReady) && (
            <label className="block space-y-2 text-sm">
              <span className="text-gray-400">Phone</span>
              <input
                className="input-field"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+27 82 000 0000"
              />
            </label>
          )}

          {error && <p className="text-sm text-red-400">{error}</p>}
          {info && <p className="text-sm text-primary">{info}</p>}

          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading
              ? "Please wait…"
              : mode === "signin"
                ? "Sign in"
                : "Create account"}
          </Button>

          {supabaseReady && (
            <>
              <div className="relative py-2 text-center text-xs text-gray-500">
                <span className="bg-[var(--surface)] px-2 relative z-10">or</span>
                <div className="absolute inset-x-0 top-1/2 h-px bg-white/10" />
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={signInWithGoogle}
                disabled={loading}
              >
                Continue with Google
              </Button>
            </>
          )}
        </form>

        {supabaseReady && (
          <p className="text-center text-sm text-gray-500">
            {mode === "signin" ? (
              <>
                No account?{" "}
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => setMode("signup")}
                >
                  Sign up
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => setMode("signin")}
                >
                  Sign in
                </button>
              </>
            )}
          </p>
        )}

        <p className="text-center text-sm text-gray-500">
          <Link href="/" className="text-primary hover:underline">
            Back to home
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-bg text-gray-400">
          Loading…
        </div>
      }
    >
      <SignInForm />
    </Suspense>
  );
}
