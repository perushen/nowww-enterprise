"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import {
  MERCHANT_DOC_CHECKLIST,
  MERCHANT_VERTICALS,
  SA_CITIES,
} from "@/lib/onboarding";
import { isMerchantCategory } from "@/lib/categories";
import { cn } from "@/lib/utils";

const STEPS = ["Partner", "Business", "Catalogue", "Compliance", "Live"];

function MerchantOnboardingInner() {
  const router = useRouter();
  const search = useSearchParams();
  const verticalParam = (search.get("vertical") || "").toUpperCase();
  const preselected = isMerchantCategory(verticalParam)
    ? [verticalParam]
    : ["GROCERY"];

  const setProfile = useSession((s) => s.setProfile);
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Durban");

  const [businessName, setBusinessName] = useState("");
  const [storefront, setStorefront] = useState("");
  const [services, setServices] = useState<string[]>(preselected);
  const [hours, setHours] = useState("08:00-20:00");
  const [bankRef, setBankRef] = useState("");

  const [docs, setDocs] = useState<Record<string, boolean>>({
    cipc: false,
    id: false,
    bank: false,
    liquor: false,
    cannabis: false,
  });
  const [terms, setTerms] = useState(false);

  const supabaseReady = isSupabaseConfigured();
  const sellsAgeGated =
    services.includes("LIQUOR") || services.includes("CANNABIS");

  function toggleService(id: string) {
    setServices((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function next() {
    setError(null);
    if (step === 1) {
      if (!name.trim() || !email.trim() || !businessName.trim()) {
        setError("Name, email and business name are required");
        return;
      }
    }
    if (step === 2) {
      if (services.length === 0) {
        setError("Select at least one vertical");
        return;
      }
    }
    if (step === 3) {
      const missing = MERCHANT_DOC_CHECKLIST.filter((d) => {
        if (d.id === "liquor") return services.includes("LIQUOR") && !docs.liquor;
        if (d.id === "cannabis")
          return services.includes("CANNABIS") && !docs.cannabis;
        return d.required && !docs[d.id];
      });
      if (missing.length) {
        setError(`Confirm: ${missing.map((m) => m.label).join(", ")}`);
        return;
      }
      if (!terms) {
        setError("Accept partner terms to continue");
        return;
      }
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  async function finish() {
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
          role: "VENDOR",
          businessName,
          city,
          services,
          onboarding: {
            type: "merchant",
            storefront,
            hours,
            bankRef,
            documents: docs,
            terms,
            sellsAgeGated,
            completedAt: new Date().toISOString(),
          },
        }),
      });
      const data = await res.json();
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
      router.push("/merchant");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <OnboardingShell
      roleLabel="Merchant"
      accent="#fbbf24"
      steps={STEPS}
      step={step}
      title={
        [
          "Sell on nowww",
          "Your business",
          "What do you sell?",
          "Compliance",
          "You are live",
        ][step]
      }
      subtitle={
        [
          "Reach customers who order food, beauty, liquor, cannabis, fashion and more - one demand network, one payouts story.",
          "Store profile powering discovery and agent recommendations.",
          "Select every vertical you are licensed to sell.",
          "Age-gated verticals need the right licences. We keep the marketplace clean.",
          "Open your merchant console and list your first products.",
        ][step]
      }
      footer={
        <div className="flex gap-3">
          {step > 0 && step < STEPS.length - 1 && (
            <Button variant="outline" className="flex-1" onClick={() => setStep((s) => s - 1)}>
              Back
            </Button>
          )}
          {step < STEPS.length - 1 && (
            <Button className="flex-1" onClick={next}>
              Continue
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}
          {step === STEPS.length - 1 && (
            <Button className="flex-1" onClick={() => void finish()} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Open merchant app
            </Button>
          )}
        </div>
      }
    >
      {step === 0 && (
        <ul className="space-y-3 text-sm text-zinc-300">
          {[
            "Multi-vertical demand (not just food)",
            "Agent-driven discovery - customers ask Noah, you sell",
            "Stripe + Ozow ready checkout",
            "Independent merchant portal - your catalogue, your prices",
          ].map((t) => (
            <li key={t} className="flex gap-3">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              {t}
            </li>
          ))}
        </ul>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <Field label="Owner full name" value={name} onChange={setName} />
          <Field label="Work email" type="email" value={email} onChange={setEmail} />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="+27…" />
          <Field
            label="Business / trading name"
            value={businessName}
            onChange={setBusinessName}
            placeholder="Glow Lab Umhlanga"
          />
          <Field
            label="Storefront address"
            value={storefront}
            onChange={setStorefront}
            placeholder="Shop 12, Gateway…"
          />
          <label className="block space-y-1.5 text-sm">
            <span className="text-zinc-400">City</span>
            <select
              className="input-field appearance-none"
              value={city}
              onChange={(e) => setCity(e.target.value)}
            >
              {SA_CITIES.map((c) => (
                <option key={c} value={c} className="bg-black">
                  {c}
                </option>
              ))}
            </select>
          </label>
          {supabaseReady && (
            <Field
              label="Password"
              type="password"
              value={password}
              onChange={setPassword}
              placeholder="Min 6 characters"
            />
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {MERCHANT_VERTICALS.map((v) => {
              const on = services.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => toggleService(v.id)}
                  className={cn(
                    "rounded-2xl border p-3.5 text-left transition",
                    on
                      ? "border-amber-400/50 bg-amber-400/10"
                      : "border-white/10 hover:border-white/20",
                  )}
                >
                  <p className="text-sm font-semibold">{v.label}</p>
                </button>
              );
            })}
          </div>
          <Field
            label="Trading hours"
            value={hours}
            onChange={setHours}
            placeholder="08:00-20:00"
          />
          <Field
            label="Payout reference (bank / account nickname)"
            value={bankRef}
            onChange={setBankRef}
            placeholder="FNB Business · nowww payouts"
          />
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3">
          {MERCHANT_DOC_CHECKLIST.map((d) => {
            const required =
              d.required ||
              (d.id === "liquor" && services.includes("LIQUOR")) ||
              (d.id === "cannabis" && services.includes("CANNABIS"));
            if (
              (d.id === "liquor" && !services.includes("LIQUOR")) ||
              (d.id === "cannabis" && !services.includes("CANNABIS"))
            ) {
              return null;
            }
            return (
              <label
                key={d.id}
                className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-3.5"
              >
                <input
                  type="checkbox"
                  checked={!!docs[d.id]}
                  onChange={(e) =>
                    setDocs((prev) => ({ ...prev, [d.id]: e.target.checked }))
                  }
                  className="mt-0.5 accent-primary"
                />
                <span className="text-sm">
                  <span className="font-medium">{d.label}</span>
                  {required && (
                    <span className="ml-2 text-[10px] font-semibold uppercase text-amber-300">
                      Required
                    </span>
                  )}
                </span>
              </label>
            );
          })}
          <label className="flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3.5 text-sm">
            <input
              type="checkbox"
              checked={terms}
              onChange={(e) => setTerms(e.target.checked)}
              className="mt-0.5 accent-primary"
            />
            <span>
              I confirm product quality, accurate pricing in ZAR, and compliance
              with SA law (including 18+ sales where applicable).
            </span>
          </label>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3 text-sm">
          <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4">
            <p className="font-semibold text-amber-200">{businessName}</p>
            <p className="mt-1 text-zinc-400">
              Verticals: {services.join(", ")}
            </p>
            <p className="mt-1 text-zinc-500">
              {storefront || "Storefront TBD"} · {city}
            </p>
          </div>
          <p className="text-zinc-400">
            Next: add products, toggle availability, and watch local demand in
            your merchant console. New and paid orders ping you live — Accept
            &amp; prepare notifies the customer instantly.
          </p>
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-400">{error}</p>}
    </OnboardingShell>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="text-zinc-400">{label}</span>
      <input
        className="input-field"
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

export function MerchantOnboarding() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg)] text-zinc-500">
          Loading…
        </div>
      }
    >
      <MerchantOnboardingInner />
    </Suspense>
  );
}
