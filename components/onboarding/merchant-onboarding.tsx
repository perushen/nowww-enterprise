"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/store";
import { emailProblem, nameProblem, normaliseSouthAfricanPhone, phoneProblem } from "@/lib/onboarding-validation";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import {
  MERCHANT_DOC_CHECKLIST,
  MERCHANT_VERTICALS,
  SA_CITIES,
} from "@/lib/onboarding";
import { isMerchantCategory } from "@/lib/categories";
import { cn } from "@/lib/utils";

const STEPS = ["Partner", "Business", "Catalogue", "Compliance", "Finish"];
/**
 * What the button that advances the flow says at each step. STEPS above holds
 * progress-chip labels -- "You", "Vehicle" -- which do not read as a sentence:
 * "Continue to You". §12 asks every important action to say what will happen,
 * so these name the destination in words a person would use. There is one per
 * step that has a next one; the final step's button already says what it does.
 */
const NEXT_LABELS = [
  "Add your business details",
  "Continue to your catalogue",
  "Continue to compliance",
  "Review your details",
];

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
  });
  const [terms, setTerms] = useState(false);

  const supabaseReady = isSupabaseConfigured();
  // Whether this browser already has a session, so the password is only demanded
  // of someone who actually needs to create one.
  const [signedIn, setSignedIn] = useState(false);

  useEffect(()=>{
    let active=true;
    void (async()=>{
      try{
        const response=await fetch("/api/profile");const current=response.ok?(await response.json()).user:null;
        const raw=localStorage.getItem("nowww-onboarding-merchant");const saved=raw?JSON.parse(raw):null;
        const draft=saved&&Date.now()-saved.savedAt<86400000&&(!current||current.email===saved.email)?saved:null;
        if(!active)return;
        if(draft){if(draft.name !== undefined) setName(draft.name);
if(draft.email !== undefined) setEmail(draft.email);
if(draft.phone !== undefined) setPhone(draft.phone);
if(draft.city !== undefined) setCity(draft.city);
if(draft.businessName !== undefined) setBusinessName(draft.businessName);
if(draft.storefront !== undefined) setStorefront(draft.storefront);
if(draft.services !== undefined) setServices(draft.services);
if(draft.hours !== undefined) setHours(draft.hours);}
        if(current){setSignedIn(true);setEmail(current.email);setName(current.name);setPhone(current.phone.startsWith("pending:")?"":current.phone);if(current.address?.city)setCity(current.address.city);}
      }catch{/* Storage may be disabled; the form remains usable. */}
    })();return()=>{active=false;};
  },[]);
  function saveDraft(){try{localStorage.setItem("nowww-onboarding-merchant",JSON.stringify({name,email,phone,city,businessName,storefront,services,hours,savedAt:Date.now()}));}catch{/* optional recovery */}}

  const sellsAgeGated =
    services.includes("LIQUOR");

  function toggleService(id: string) {
    setServices((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function next() {
    setError(null);
    if (step === 1) {
      if (!businessName.trim()) {
        setError("Enter the trading name of the store.");
        return;
      }
      // Same reason as the driver flow: the server requires a valid South
      // African phone and refuses four steps later, naming five possible causes.
      const problem = nameProblem(name) || emailProblem(email) || phoneProblem(phone);
      if (problem) {
        setError(problem);
        return;
      }
      // Checked here rather than at the end. The password lives on this step and
      // the account is created four steps later, so a short one used to be
      // rejected long after it could be connected to the field that caused it.
      if (supabaseReady && !signedIn && password.trim().length < 8) {
        setError("Choose a password of at least 8 characters. You will use it to sign in.");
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
    saveDraft();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          // Normalised, not as typed: the server wants +27…
          phone: normaliseSouthAfricanPhone(phone) ?? phone,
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
      if (data.requiresEmailVerification) {
        setError("Check your email to verify your account, then sign in to continue onboarding.");
        return;
      }
      if (!res.ok) throw new Error(data.error || "Registration failed");

      try{localStorage.removeItem("nowww-onboarding-merchant");}catch{/* optional recovery */}
      setProfile({
        userId: data.user.id,
        name: data.user.name,
        email: data.user.email,
        phone: data.user.phone,
        role: data.user.role,
        city,
        onboarded: true,
      });
      // Straight to the upload screen rather than the dashboard. This is the
      // first moment a document can be stored -- the account now exists, so
      // there is an auth.uid() to own the folder -- and an applicant who lands
      // on a dashboard instead has no reason to ever find the page that
      // unblocks their approval.
      router.push("/merchant/documents");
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
          "Review and finish",
        ][step]
      }
      subtitle={
        [
          "Reach customers who order food, beauty, liquor, fashion and more - one demand network, one payouts story.",
          "Store profile powering discovery and agent recommendations.",
          "Select every vertical you are licensed to sell.",
          "Age-gated verticals need the right licences. We keep the marketplace clean.",
          "Check your details, then create your merchant account. Nothing has been created yet.",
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
              {NEXT_LABELS[step]}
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
      {step === 0 && <p className="mb-6 text-sm">Already have an account, or prefer Google or Apple? <Link className="text-primary underline" href="/auth/sign-in?next=%2Fonboard%2Fmerchant" onClick={saveDraft}>Sign in to continue</Link>.</p>}
      {step === 0 && (
        <ul className="space-y-3 text-sm text-muted">
          {[
            "Multi-vertical demand (not just food)",
            "Agent-driven discovery - customers ask Noah, you sell",
            "Stripe ZAR card checkout",
            "Independent merchant portal - your catalogue, your prices",
          ].map((t) => (
            <li key={t} className="flex gap-3">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              {t}
            </li>
          ))}
        </ul>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <Field label="Owner full name" value={name} onChange={setName} />
          <Field label="Work email" type="email" value={email} onChange={setEmail} />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="082 123 4567" />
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
            <span className="text-muted">City</span>
            <select
              className="input-field appearance-none"
              value={city}
              onChange={(e) => setCity(e.target.value)}
            >
              {SA_CITIES.map((c) => (
                <option key={c} value={c} className="bg-background">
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
              placeholder="At least 8 characters"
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
                      : "border-foreground/10 hover:border-foreground/20",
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
          {/*
            Declarations, not documents. The account is created when this form
            finishes, and a document can only be stored once it exists, because
            the bucket's policies match a path against the signed-in person.
            /merchant/documents is where the files actually go.
          */}
          <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.02] p-3.5 text-sm">
            <p className="font-medium text-foreground">Confirm what you have</p>
            <p className="mt-1 text-xs text-muted">
              Ticking a box does not upload anything. Once your store exists you will be asked to upload each
              document, and an operator has to see them before you can trade.
            </p>
          </div>
          {MERCHANT_DOC_CHECKLIST.map((d) => {
            const required =
              d.required ||
              (d.id === "liquor" && services.includes("LIQUOR"));
            if (
              (d.id === "liquor" && !services.includes("LIQUOR"))
            ) {
              return null;
            }
            return (
              <label
                key={d.id}
                className="flex cursor-pointer items-start gap-3 rounded-2xl border border-foreground/10 bg-foreground/[0.02] p-3.5"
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
                    <span className="ml-2 text-[10px] font-semibold uppercase text-warning">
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
            <p className="font-semibold text-warning">{businessName}</p>
            <p className="mt-1 text-muted">
              Verticals: {services.join(", ")}
            </p>
            <p className="mt-1 text-muted">
              {storefront || "Storefront TBD"} · {city}
            </p>
          </div>
          {/*
            The old copy sent them to the console as though the store were open.
            It is not: nothing trades until an operator approves it, and an
            operator cannot approve a store with no documents.
          */}
          <p className="text-warning">
            <strong className="font-medium">Next: upload your documents.</strong> Your CIPC registration, the
            owner&apos;s ID and a bank letter. An operator has to see them before your store can trade.
          </p>
          <p className="text-muted">
            After that: add products, toggle availability, and watch local demand in your merchant console. New
            and paid orders ping you live — Accept &amp; prepare notifies the customer instantly.
          </p>
        </div>
      )}

      {/* role=alert so somebody using a screen reader is told, rather than
          left on a step that silently will not advance. */}
      {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}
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
      <span className="text-muted">{label}</span>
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
        <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg)] text-muted">
          Loading…
        </div>
      }
    >
      <MerchantOnboardingInner />
    </Suspense>
  );
}
