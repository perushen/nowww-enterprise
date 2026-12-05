"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { AddressSearch } from "@/components/map/address-search";
import { OfficialCalls } from "@/components/control-room/official-calls";
import { apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";

/**
 * Asking for help, the way you ask for a ride.
 *
 * One question per screen, each a large choice, so someone frightened and
 * using one hand is never faced with a form. The order is the directive's
 * (§16): danger first, then what, then where, then whether it is safe to talk,
 * then the fee, then an explicit "Request help". The official numbers are on
 * every screen, above everything, whatever happens below them.
 */

type Service = { id: string; label: string; detail: string };
type Start = {
  enabled: boolean;
  eligible: boolean;
  reason: "switched_off" | "signed_out" | "not_verified" | "terms_not_accepted" | null;
  message: string | null;
  services: Service[];
  openCase: { id: string } | null;
};
type Place = { address: string; lat: number; lng: number };
type Quote = { available: true; maxFeeCents: number; minFeeCents: number; responders: number } | { available: false; message: string };
type Step = "danger" | "urgency" | "service" | "where" | "talk" | "review";

export function HelpRequest() {
  const router = useRouter();
  const [start, setStart] = useState<Start | null>(null);
  const [loadError, setLoadError] = useState("");
  const [step, setStep] = useState<Step>("danger");
  const [urgency, setUrgency] = useState<"IMMEDIATE" | "URGENT" | "CONCERN" | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [address, setAddress] = useState("");
  const [place, setPlace] = useState<Place | null>(null);
  const [safeToTalk, setSafeToTalk] = useState(true);
  const [description, setDescription] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch("/api/control-room", { cache: "no-store" });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Control Room could not be loaded.");
        if (cancelled) return;
        if (body.openCase) { router.replace(`/help/${body.openCase.id}`); return; }
        setStart(body);
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Control Room could not be loaded.");
      }
    })();
    return () => { cancelled = true; };
  }, [router]);

  async function review() {
    if (!service || !place) return;
    setBusy(true); setError(""); setQuote(null);
    try {
      const res = await apiFetch("/api/control-room/quote", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ service: service.id, lat: place.lat, lng: place.lng }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "The fee could not be checked.");
      setQuote(body);
      setStep("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The fee could not be checked.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!service || !place || !urgency || !quote?.available) return;
    setBusy(true); setError("");
    try {
      const res = await apiFetch("/api/control-room/cases", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          service: service.id, urgency, lat: place.lat, lng: place.lng, place: place.address,
          description, safeToTalk, agreedFeeCents: quote.maxFeeCents,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Your request could not be sent.");
      router.replace(`/help/${body.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your request could not be sent.");
      setBusy(false);
    }
  }

  const immediate = urgency === "IMMEDIATE";

  return (
    <div className="help-flow">
      <header className="page-intro">
        <span className="eyebrow">CONTROL ROOM</span>
        <h1>I need help</h1>
        <p>Private responders near you: security, ambulance, towing and more. Official services are always first.</p>
      </header>

      <OfficialCalls lead={immediate || !start?.eligible} />

      {loadError && <p className="help-card" role="alert">{loadError}</p>}
      {!start && !loadError && <p className="help-card" role="status"><Loader2 className="animate-spin" size={18} aria-hidden /> Opening Control Room…</p>}

      {start && !start.eligible && <NotYet start={start} />}

      {start?.eligible && step === "danger" && (
        <section className="help-card" aria-labelledby="q-danger">
          <h2 id="q-danger">Are you in immediate danger right now?</h2>
          <div className="help-choices">
            <button type="button" className="help-choice" onClick={() => { setUrgency("IMMEDIATE"); setStep("service"); }}>
              <b>Yes</b><small>Call above first. You can also ask a private responder.</small>
            </button>
            <button type="button" className="help-choice" onClick={() => setStep("urgency")}>
              <b>No</b><small>But I need help</small>
            </button>
          </div>
        </section>
      )}

      {start?.eligible && step === "urgency" && (
        <section className="help-card" aria-labelledby="q-urgency">
          <h2 id="q-urgency">How soon do you need help?</h2>
          <div className="help-choices">
            <button type="button" className="help-choice" onClick={() => { setUrgency("URGENT"); setStep("service"); }}>
              <b>Urgent</b><small>As soon as possible</small>
            </button>
            <button type="button" className="help-choice" onClick={() => { setUrgency("CONCERN"); setStep("service"); }}>
              <b>A safety concern</b><small>Not an emergency</small>
            </button>
          </div>
        </section>
      )}

      {start?.eligible && step === "service" && (
        <section className="help-card" aria-labelledby="q-service">
          <h2 id="q-service">What help do you need?</h2>
          <div className="help-choices">
            {start.services.map((s) => (
              <button key={s.id} type="button" className="help-choice" aria-pressed={service?.id === s.id}
                onClick={() => { setService(s); setStep("where"); }}>
                <b>{s.label}</b><small>{s.detail}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      {start?.eligible && step === "where" && (
        <section className="help-card" aria-labelledby="q-where">
          <h2 id="q-where">Where are you?</h2>
          <p>We use your phone’s location. Check it, or type the address.</p>
          <AddressSearch autoLocate label="Your location" value={address}
            onChange={(v) => { setAddress(v); setPlace(null); }} onSelect={(p) => setPlace(p)}
            placeholder="Street, suburb or landmark" />
          <div className="help-actions">
            <button type="button" className="action-primary" disabled={!place} onClick={() => setStep("talk")}>This is where I am</button>
          </div>
        </section>
      )}

      {start?.eligible && step === "talk" && (
        <section className="help-card" aria-labelledby="q-talk">
          <h2 id="q-talk">Is it safe for the responder to phone you?</h2>
          <div className="help-choices">
            <button type="button" className="help-choice" aria-pressed={safeToTalk} onClick={() => setSafeToTalk(true)}>
              <b>Yes, they can call</b><small>Through a NOWWW line</small>
            </button>
            <button type="button" className="help-choice" aria-pressed={!safeToTalk} onClick={() => setSafeToTalk(false)}>
              <b>No, don’t call me</b><small>A ringing phone could put me at risk</small>
            </button>
          </div>
          <label className="block text-sm">
            Anything the responder should know? <span className="text-muted">(optional)</span>
            <textarea className="input-field" rows={3} maxLength={500} value={description}
              onChange={(e) => setDescription(e.target.value)} placeholder="For example: grey car at the gate, second floor, gate code 1234" />
          </label>
          {error && <p role="alert" className="text-danger">{error}</p>}
          <div className="help-actions">
            <button type="button" className="action-primary" disabled={busy} onClick={() => void review()}>
              {busy ? "Checking…" : "Review"}
            </button>
          </div>
        </section>
      )}

      {start?.eligible && step === "review" && quote && service && place && (
        <section className="help-card" aria-labelledby="q-review">
          <h2 id="q-review">Review and request</h2>
          {quote.available ? (
            <>
              <dl className="help-review">
                <div><dt>Help</dt><dd>{service.label}</dd></div>
                <div><dt>Where</dt><dd>{place.address}</dd></div>
                <div><dt>Phone calls</dt><dd>{safeToTalk ? "Allowed" : "Not safe"}</dd></div>
                <div><dt>Fee</dt><dd>{quote.minFeeCents === quote.maxFeeCents ? formatZar(quote.maxFeeCents / 100) : `Up to ${formatZar(quote.maxFeeCents / 100)}`}</dd></div>
              </dl>
              <p>
                Sent to {quote.responders === 1 ? "the responder" : `${quote.responders} responders`} covering this area. The first to accept takes it.
                {quote.minFeeCents !== quote.maxFeeCents && ` You pay that responder’s fee, which is between ${formatZar(quote.minFeeCents / 100)} and ${formatZar(quote.maxFeeCents / 100)}.`}
                {" "}You’ll see as soon as someone accepts, or if nobody has.
              </p>
              {error && <p role="alert" className="text-danger">{error}</p>}
              <div className="help-actions">
                <button type="button" className="action-primary" disabled={busy} onClick={() => void submit()}>
                  {busy ? "Sending…" : "Request help"}
                </button>
                <button type="button" className="action-secondary" disabled={busy} onClick={() => setStep("service")}>Change</button>
              </div>
            </>
          ) : (
            <>
              <p role="alert">{quote.message}</p>
              <div className="help-actions">
                <button type="button" className="action-secondary" onClick={() => setStep("service")}>Choose different help</button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

/** Why this person cannot ask yet, and the one next step that fixes it. */
function NotYet({ start }: { start: Start }) {
  const next =
    start.reason === "signed_out" ? { href: "/auth/sign-in?next=%2Fhelp", label: "Sign in" }
    : start.reason === "not_verified" || start.reason === "terms_not_accepted" ? { href: "/help/verify", label: start.reason === "not_verified" ? "Verify my identity" : "Read and accept the terms" }
    : null;
  return (
    <section className="help-card" aria-labelledby="not-yet">
      <h2 id="not-yet"><ShieldCheck size={20} aria-hidden /> {start.reason === "switched_off" ? "Not available yet" : "One step first"}</h2>
      <p>{start.message}</p>
      {next && <div className="help-actions"><Link className="action-primary" href={next.href}>{next.label}</Link></div>}
    </section>
  );
}
