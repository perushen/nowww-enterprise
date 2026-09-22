"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { CUSTOMER_INTERESTS, SA_CITIES } from "@/lib/onboarding";
import {
  emailProblem, nameProblem, normaliseSouthAfricanPhone, passwordProblem, phoneProblem,
} from "@/lib/onboarding-validation";
import { cn } from "@/lib/utils";

const STEPS = ["Welcome", "You", "Location", "Interests", "Finish"];
/**
 * What the button that advances the flow says at each step. STEPS above holds
 * progress-chip labels -- "You", "Vehicle" -- which do not read as a sentence:
 * "Continue to You". §12 asks every important action to say what will happen,
 * so these name the destination in words a person would use. There is one per
 * step that has a next one; the final step's button already says what it does.
 */
const NEXT_LABELS = [
  "Create your account",
  "Continue to your location",
  "Continue to your interests",
  "Review your details",
];

export function CustomerOnboarding() {
  const router = useRouter();
  const setProfile = useSession((s) => s.setProfile);
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Durban");
  const [suburb, setSuburb] = useState("");
  const [interests, setInterests] = useState<string[]>(["RIDE", "GROCERY"]);
  const [ageConfirm, setAgeConfirm] = useState(false);
  const [marketing, setMarketing] = useState(false);

  const supabaseReady = isSupabaseConfigured();

  useEffect(()=>{
    let active=true;
    void (async()=>{
      try{
        const response=await fetch("/api/profile");const current=response.ok?(await response.json()).user:null;
        const raw=localStorage.getItem("nowww-onboarding-customer");const saved=raw?JSON.parse(raw):null;
        const draft=saved&&Date.now()-saved.savedAt<86400000&&(!current||current.email===saved.email)?saved:null;
        if(!active)return;
        if(draft){if(draft.name !== undefined) setName(draft.name);
if(draft.email !== undefined) setEmail(draft.email);
if(draft.phone !== undefined) setPhone(draft.phone);
if(draft.city !== undefined) setCity(draft.city);
if(draft.suburb !== undefined) setSuburb(draft.suburb);
if(draft.interests !== undefined) setInterests(draft.interests);}
        if(current){setEmail(current.email);setName(current.name);setPhone(current.phone.startsWith("pending:")?"":current.phone);if(current.address?.city)setCity(current.address.city);}
      }catch{/* Storage may be disabled; the form remains usable. */}
    })();return()=>{active=false;};
  },[]);
  function saveDraft(){try{localStorage.setItem("nowww-onboarding-customer",JSON.stringify({name,email,phone,city,suburb,interests,savedAt:Date.now()}));}catch{/* optional recovery */}}


  function toggleInterest(id: string) {
    setInterests((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function next() {
    setError(null);
    if (step === 1) {
      /**
       * Checked here, on the step where these are typed.
       *
       * The server requires a valid South African phone and refuses at the final
       * button with a message naming five possible causes -- by which point this
       * step is three screens back and the offending field is not on the page.
       * Somebody who wrote their number the way South Africans write it filled in
       * the whole form and was told to start again.
       */
      const problem =
        nameProblem(name) ||
        emailProblem(email) ||
        phoneProblem(phone) ||
        passwordProblem(password, supabaseReady);
      if (problem) {
        setError(problem);
        return;
      }
    }
    if (step === 3) {
      if (interests.length === 0) {
        setError("Pick at least one interest");
        return;
      }
      const needsAge =
        interests.includes("LIQUOR");
      if (needsAge && !ageConfirm) {
        setError("Confirm you are 18+ for liquor");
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
          // Normalised, not as typed: the server wants +27…, and a person who
          // wrote 082 123 4567 meant exactly that number.
          phone: normaliseSouthAfricanPhone(phone) ?? phone,
          password: password || undefined,
          role: "USER",
          city,
          onboarding: {
            type: "customer",
            suburb,
            interests,
            ageConfirm,
            marketing,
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

      try{localStorage.removeItem("nowww-onboarding-customer");}catch{/* optional recovery */}
      setProfile({
        userId: data.user.id,
        name: data.user.name,
        email: data.user.email,
        phone: data.user.phone,
        role: data.user.role,
        city,
        onboarded: true,
      });
      router.push("/customer");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <OnboardingShell
      roleLabel="Customer"
      steps={STEPS}
      step={step}
      title={
        [
          "Welcome to nowww",
          "Create your account",
          "Where should we serve you?",
          "What do you need most?",
          "Review and finish",
        ][step]
      }
      subtitle={
        [
          "One app for rides, food, beauty, liquor and more - one app for every errand, without juggling five others.",
          "Takes under two minutes. No credit card required to start.",
          "We optimise ETAs, offers and merchant discovery around your city.",
          "Personalise your feed and agent. Change anytime in settings.",
          "Review your details, then finish creating your account.",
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
              Enter nowww
            </Button>
          )}
        </div>
      }
    >
      {step === 0 && <p className="mb-6 text-sm">Already have an account, or prefer Google or Apple? <Link className="text-primary underline" href="/auth/sign-in?next=%2Fonboard%2Fcustomer" onClick={saveDraft}>Sign in to continue</Link>.</p>}
      {step === 0 && (
        <ul className="space-y-4 text-sm text-muted">
          {[
            "Ask Noah to help plan your request",
            // Named Stripe, which is not the provider. A first screen that is
            // wrong about how you pay is a poor start.
            "Live ride quotes and secure card payments in rands",
            "Beauty, liquor with proper 18+ controls",
            "Independent customer, driver and merchant apps",
          ].map((t) => (
            <li key={t} className="flex gap-3">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Check className="h-3 w-3" />
              </span>
              {t}
            </li>
          ))}
        </ul>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <Field label="Full name" value={name} onChange={setName} required />
          <Field label="Email" type="email" value={email} onChange={setEmail} required />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="082 123 4567" required />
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
          <Field
            label="Suburb / area"
            value={suburb}
            onChange={setSuburb}
            placeholder="e.g. Umhlanga Rocks"
          />
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {CUSTOMER_INTERESTS.map((item) => {
              const on = interests.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleInterest(item.id)}
                  className={cn(
                    "rounded-2xl border p-3.5 text-left transition",
                    on
                      ? "border-primary bg-primary/10"
                      : "border-foreground/10 bg-foreground/[0.02] hover:border-foreground/20",
                  )}
                >
                  <p className="text-sm font-semibold">{item.label}</p>
                  <p className="mt-0.5 text-xs text-muted">{item.desc}</p>
                </button>
              );
            })}
          </div>
          {(interests.includes("LIQUOR")) && (
            <label className="flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-3 text-sm">
              <input
                type="checkbox"
                checked={ageConfirm}
                onChange={(e) => setAgeConfirm(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                I confirm I am 18+ for liquor. ID will be checked on
                delivery.
              </span>
            </label>
          )}
          <label className="flex items-start gap-2.5 text-sm text-muted">
            <input
              type="checkbox"
              checked={marketing}
              onChange={(e) => setMarketing(e.target.checked)}
              className="mt-0.5 accent-primary"
            />
            Send me offers and agent tips (optional)
          </label>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4 text-sm">
          <div className="rounded-2xl border border-primary/25 bg-primary/10 p-4">
            <p className="font-semibold text-primary">Account summary</p>
            <p className="mt-2 text-muted">{name}</p>
            <p className="text-muted">{email}</p>
            <p className="mt-1 text-muted">
              {suburb ? `${suburb}, ` : ""}
              {city}
            </p>
            <p className="mt-2 text-xs text-muted">
              Interests: {interests.join(", ")}
            </p>
          </div>
          <p className="text-muted">
            Next: open your home, talk to Noah, or book a ride. Live alerts
            track Generals and store preparation in real time.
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
  required,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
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
        required={required}
        placeholder={placeholder}
      />
    </label>
  );
}
