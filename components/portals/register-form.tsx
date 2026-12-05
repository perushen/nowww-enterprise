"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useSession, type AppRole } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/client";

export function RegisterForm({
  role,
  redirectTo,
}: {
  role: AppRole;
  redirectTo: string;
}) {
  const router = useRouter();
  const setProfile = useSession((s) => s.setProfile);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [city, setCity] = useState("Durban");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supabaseReady = isSupabaseConfigured();

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          phone,
          password: password || undefined,
          role,
          businessName: role === "VENDOR" ? businessName : undefined,
          vehicle: role === "DRIVER" ? vehicle : undefined,
          city,
          services:
            role === "VENDOR" ? ["GROCERY", "DELIVERY"] : undefined,
        }),
      });
      const data = await res.json();
      if (data.requiresEmailVerification) {
        setError("Check your email to verify your account, then sign in to continue onboarding.");
        return;
      }
      if (!res.ok) throw new Error(data.error || "Registration failed");

      setProfile({
        userId: data.user.id,
        name: data.user.name,
        email: data.user.email,
        phone: data.user.phone,
        role: data.user.role,
        city,
        onboarded: true,
      });
      router.push(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="card-surface space-y-4 p-6">
      <label className="block space-y-1.5 text-sm">
        <span className="text-muted">Full name</span>
        <input
          className="input-field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </label>
      <label className="block space-y-1.5 text-sm">
        <span className="text-muted">Email</span>
        <input
          type="email"
          className="input-field"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>
      <label className="block space-y-1.5 text-sm">
        <span className="text-muted">Phone</span>
        <input
          className="input-field"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="+27…"
        />
      </label>
      <label className="block space-y-1.5 text-sm">
        <span className="text-muted">City</span>
        <input
          className="input-field"
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
      </label>
      {supabaseReady && (
        <label className="block space-y-1.5 text-sm">
          <span className="text-muted">Password</span>
          <input
            type="password"
            className="input-field"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            placeholder="At least 8 characters"
          />
        </label>
      )}
      {role === "VENDOR" && (
        <label className="block space-y-1.5 text-sm">
          <span className="text-muted">Business name</span>
          <input
            className="input-field"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            required
            placeholder="FreshMart Umhlanga"
          />
        </label>
      )}
      {role === "DRIVER" && (
        <label className="block space-y-1.5 text-sm">
          <span className="text-muted">Vehicle</span>
          <input
            className="input-field"
            value={vehicle}
            onChange={(e) => setVehicle(e.target.value)}
            required
            placeholder="Toyota Corolla · ND 123 GP"
          />
        </label>
      )}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={loading}>
        {loading ? "Creating account…" : "Create account & continue"}
      </Button>
      <p className="text-center text-xs text-muted">
        {supabaseReady
          ? "Secured with Supabase when password is set"
          : "Demo mode: account stored in Postgres (no password)"}
      </p>
    </form>
  );
}
