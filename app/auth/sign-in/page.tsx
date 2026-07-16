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
  const isAdminNext = nextPath.startsWith("/admin");

  const [mode, setMode] = useState<"signin" | "signup" | "magic">("magic");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(
    isAdminNext ? "om3gaholdings@gmail.com" : "",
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

    setProfile({
      userId: syncData?.user?.id || "",
      name: syncData?.user?.name || opts.name || opts.email.split("@")[0],
      email: opts.email,
      phone: syncData?.user?.phone || opts.phone || "",
      role: syncData?.user?.role || "USER",
      city: "Durban",
      onboarded: true,
    });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);

    // Demo local session when Supabase env is missing
    if (!supabaseReady) {
      setProfile({
        name: name || email.split("@")[0],
        email,
        phone,
        role: "ADMIN",
        city: "Durban",
        onboarded: true,
      });
      router.push(nextPath.startsWith("/") ? nextPath : "/");
      router.refresh();
      return;
    }

    try {
      const supabase = createClient();
      const redirectNext = nextPath.startsWith("/") ? nextPath : "/";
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
          await applySession({ email: email.trim().toLowerCase(), name, phone });
          router.push(redirectNext);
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

      await applySession({
        email: email.trim().toLowerCase(),
        name,
        phone,
      });
      router.push(redirectNext);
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
          <p className="mt-2 text-sm text-gray-400">
            {supabaseReady
              ? mode === "magic"
                ? "We'll email you a one-tap magic link — no password needed"
                : "Secure auth powered by Supabase"
              : "Demo mode: local session (add Supabase keys for real auth)"}
          </p>
          {isAdminNext && (
            <p className="mt-3 rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-xs leading-relaxed text-primary">
              Enterprise admin allowlist:{" "}
              <span className="font-mono">om3gaholdings@gmail.com</span>,{" "}
              <span className="font-mono">admin@nowww.app</span>. Use a magic
              link or password for those emails to open the ops console.
            </p>
          )}
        </div>

        {supabaseReady && (
          <div className="flex rounded-full border border-white/10 bg-white/[0.03] p-1 text-xs font-medium">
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
                    ? "flex-1 rounded-full bg-primary px-3 py-2 text-black"
                    : "flex-1 rounded-full px-3 py-2 text-zinc-400 transition hover:text-white"
                }
              >
                {label}
              </button>
            ))}
          </div>
        )}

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
              autoComplete="email"
            />
          </label>
          {isAdminNext && (
            <div className="flex flex-wrap gap-2">
              {["om3gaholdings@gmail.com", "admin@nowww.app"].map((addr) => (
                <button
                  key={addr}
                  type="button"
                  onClick={() => setEmail(addr)}
                  className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-primary/40 hover:text-primary"
                >
                  {addr}
                </button>
              ))}
            </div>
          )}
          {supabaseReady && mode !== "magic" && (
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
                autoComplete={
                  mode === "signup" ? "new-password" : "current-password"
                }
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
              : mode === "magic"
                ? "Email magic link"
                : mode === "signin"
                  ? "Sign in"
                  : "Create account"}
          </Button>
        </form>

        <p className="text-center text-sm text-gray-500">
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
