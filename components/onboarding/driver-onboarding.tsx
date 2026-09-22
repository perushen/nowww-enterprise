"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Loader2, Upload } from "lucide-react";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/store";
import { emailProblem, nameProblem, normaliseSouthAfricanPhone, phoneProblem } from "@/lib/onboarding-validation";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import {
  DRIVER_DOC_CHECKLIST,
  DRIVER_VEHICLE_TYPES,
  SA_CITIES,
} from "@/lib/onboarding";
import { cn } from "@/lib/utils";

const STEPS = ["Why drive", "You", "Vehicle", "Documents", "Finish"];
/**
 * What the button that advances the flow says at each step. STEPS above holds
 * progress-chip labels -- "You", "Vehicle" -- which do not read as a sentence:
 * "Continue to You". §12 asks every important action to say what will happen,
 * so these name the destination in words a person would use. There is one per
 * step that has a next one; the final step's button already says what it does.
 */
const NEXT_LABELS = [
  "Create your General profile",
  "Continue to your vehicle",
  "Continue to your documents",
  "Review your details",
];

export function DriverOnboarding() {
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

  const [vehicleType, setVehicleType] = useState("go");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [plate, setPlate] = useState("");
  const [color, setColor] = useState("");

  const [docs, setDocs] = useState<Record<string, boolean>>({
    id: false,
    license: false,
    registration: false,
    photo: false,
    pdp: false,
  });
  const [safety, setSafety] = useState(false);

  const supabaseReady = isSupabaseConfigured();

  useEffect(()=>{
    let active=true;
    void (async()=>{
      try{
        const response=await fetch("/api/profile");const current=response.ok?(await response.json()).user:null;
        const raw=localStorage.getItem("nowww-onboarding-driver");const saved=raw?JSON.parse(raw):null;
        const draft=saved&&Date.now()-saved.savedAt<86400000&&(!current||current.email===saved.email)?saved:null;
        if(!active)return;
        if(draft){if(draft.name !== undefined) setName(draft.name);
if(draft.email !== undefined) setEmail(draft.email);
if(draft.phone !== undefined) setPhone(draft.phone);
if(draft.city !== undefined) setCity(draft.city);
if(draft.vehicleType !== undefined) setVehicleType(draft.vehicleType);
if(draft.make !== undefined) setMake(draft.make);
if(draft.model !== undefined) setModel(draft.model);
if(draft.year !== undefined) setYear(draft.year);
if(draft.plate !== undefined) setPlate(draft.plate);
if(draft.color !== undefined) setColor(draft.color);}
        if(current){setEmail(current.email);setName(current.name);setPhone(current.phone.startsWith("pending:")?"":current.phone);if(current.address?.city)setCity(current.address.city);}
      }catch{/* Storage may be disabled; the form remains usable. */}
    })();return()=>{active=false;};
  },[]);
  function saveDraft(){try{localStorage.setItem("nowww-onboarding-driver",JSON.stringify({name,email,phone,city,vehicleType,make,model,year,plate,color,savedAt:Date.now()}));}catch{/* optional recovery */}}


  function next() {
    setError(null);
    if (step === 1) {
      const problem = nameProblem(name) || emailProblem(email) || phoneProblem(phone);
      if (problem) {
        setError(problem);
        return;
      }
      // The password lives on this step; the account is created three steps
      // later. Rejecting it there stranded people far from the cause.
      if (password.trim().length && password.trim().length < 8) {
        setError("Choose a password of at least 8 characters. You will use it to sign in.");
        return;
      }
    }
    if (step === 2) {
      if (!make.trim() || !model.trim() || !plate.trim()) {
        setError("Vehicle make, model and plate are required");
        return;
      }
    }
    if (step === 3) {
      const missing = DRIVER_DOC_CHECKLIST.filter(
        (d) => d.required && !docs[d.id],
      );
      if (missing.length) {
        setError(`Confirm: ${missing.map((m) => m.label).join(", ")}`);
        return;
      }
      if (!safety) {
        setError("Accept the safety commitment to continue");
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
      const vehicle = [
        make,
        model,
        year && `(${year})`,
        color,
        "·",
        plate.toUpperCase(),
        "·",
        vehicleType.toUpperCase(),
      ]
        .filter(Boolean)
        .join(" ");

      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          // Normalised, not as typed: the server wants +27…
          phone: normaliseSouthAfricanPhone(phone) ?? phone,
          password: password || undefined,
          role: "DRIVER",
          rideProduct: vehicleType,
          vehicle,
          city,
          onboarding: {
            type: "driver",
            vehicleType,
            make,
            model,
            year,
            plate: plate.toUpperCase(),
            color,
            documents: docs,
            safety,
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

      try{localStorage.removeItem("nowww-onboarding-driver");}catch{/* optional recovery */}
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
      router.push("/driver/documents");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <OnboardingShell
      roleLabel="General"
      accent="#60a5fa"
      steps={STEPS}
      step={step}
      title={
        [
          "Drive & deliver with nowww",
          "General profile",
          "Your vehicle",
          "Documents checklist",
          "Review and finish",
        ][step]
      }
      subtitle={
        [
          "Be your own boss. Earn on rides and multi-vertical deliveries - food, beauty, liquor and more. Peak bonuses and flexible hours, ops for SA.",
          "We use this for trip matching, support and payouts.",
          "Choose the product tier you want to serve (Go, Comfort, XL…).",
          "Demo mode: confirm documents on hand. Production can upload to secure storage.",
          "Check your details, then create your account. Nothing has been created yet, and an operator still has to approve you before jobs are offered.",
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
              Open General app
            </Button>
          )}
        </div>
      }
    >
      {step === 0 && <p className="mb-6 text-sm">Already have an account, or prefer Google or Apple? <Link className="text-primary underline" href="/auth/sign-in?next=%2Fonboard%2Fdriver" onClick={saveDraft}>Sign in to continue</Link>.</p>}
      {step === 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { t: "Earnings", d: "Keep more of every trip with transparent ZAR fares." },
            { t: "Flexibility", d: "Go online when you want. No shifts forced." },
            { t: "Live jobs", d: "Paid requests alert you in seconds across rides and verticals." },
          ].map((x) => (
            <div key={x.t} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4">
              <p className="font-semibold text-primary">{x.t}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">{x.d}</p>
            </div>
          ))}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <Field label="Full name" value={name} onChange={setName} />
          <Field label="Email" type="email" value={email} onChange={setEmail} />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="+27…" />
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted">Home city</span>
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
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            Product tier
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {DRIVER_VEHICLE_TYPES.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setVehicleType(v.id)}
                className={cn(
                  "rounded-2xl border p-3 text-left transition",
                  vehicleType === v.id
                    ? "border-sky-400/50 bg-sky-400/10"
                    : "border-foreground/10 hover:border-foreground/20",
                )}
              >
                <p className="text-sm font-semibold">{v.label}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {v.desc} · {v.seats} seats
                </p>
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Make" value={make} onChange={setMake} placeholder="Toyota" />
            <Field label="Model" value={model} onChange={setModel} placeholder="Corolla" />
            <Field label="Year" value={year} onChange={setYear} placeholder="2020" />
            <Field label="Colour" value={color} onChange={setColor} placeholder="White" />
          </div>
          <Field
            label="Number plate"
            value={plate}
            onChange={setPlate}
            placeholder="ND 123 GP"
          />
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3">
          {/*
            These are declarations, not documents. The account does not exist
            yet -- it is created when this form finishes -- and a document can
            only be stored once it does, because the bucket's policies match a
            path against the signed-in person. So this step asks what you have,
            and /driver/documents is where you send it.
          */}
          <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.02] p-3.5 text-sm">
            <p className="font-medium text-foreground">Confirm what you have</p>
            <p className="mt-1 text-xs text-muted">
              Ticking a box does not upload anything. Once your account exists you will be asked to upload each
              document, and an operator has to see them before you can drive.
            </p>
          </div>
          {DRIVER_DOC_CHECKLIST.map((d) => (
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
                <span className="font-medium text-foreground">{d.label}</span>
                {d.required && (
                  <span className="ml-2 text-[10px] font-semibold uppercase text-warning">
                    Required
                  </span>
                )}
              </span>
            </label>
          ))}
          <label className="flex items-start gap-3 rounded-2xl border border-primary/25 bg-primary/10 p-3.5 text-sm">
            <input
              type="checkbox"
              checked={safety}
              onChange={(e) => setSafety(e.target.checked)}
              className="mt-0.5 accent-primary"
            />
            <span>
              I commit to safe driving, valid insurance, and treating riders with
              respect - the nowww General standard.
            </span>
          </label>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3 text-sm text-muted">
          <div className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 text-primary" />
            Profile and vehicle captured
          </div>
          {/*
            This step used to claim the checklist was complete and that you were
            ready to claim jobs. Neither was true: the checklist was four ticks,
            and nothing dispatches until an operator approves the account. What
            it says now is what actually happens next.
          */}
          <div className="flex gap-2">
            <Upload className="mt-0.5 h-4 w-4 text-warning" />
            <span>
              <strong className="font-medium text-foreground">Next: upload your documents.</strong> Your ID,
              licence and registration disc. An operator has to see them.
            </span>
          </div>
          <div className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 text-primary" />
            An operator reviews your application, then you can go online
          </div>
          <p className="pt-2 text-muted">
            Tip: go online during peak hours for higher demand and better
            earnings.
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
