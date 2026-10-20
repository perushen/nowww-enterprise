"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch, useSession } from "@/lib/store";
import { SERVICE_INTAKE_SCOPES, ServiceIntakeValidationError, evaluateServiceIntake, isServiceIntakeScope, parseServiceIntakeMutation, parseServiceIntakeSnapshot, type ServiceIntakeScope, type ServiceIntakeSnapshot } from "@/lib/service-intake-policy";

const labels: Record<ServiceIntakeScope, string> = { GLOBAL: "All services", RIDE: "Rides", PARCEL: "Parcels", MERCHANT_DELIVERY: "Merchant deliveries", MERCHANT_COLLECTION: "Merchant collection" };
const endpoint = "/api/admin/service-intake";
const timestamp = (value: string) => new Date(value).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" });

function OwnedServiceIntake({ owner, role, scope }: { owner: string; role: string; scope: ServiceIntakeScope }) {
  const router = useRouter();
  const [snapshot,setSnapshot] = useState<ServiceIntakeSnapshot | null>(null);
  const [busy,setBusy] = useState(false), [verified,setVerified] = useState(false), [uncertain,setUncertain] = useState(false);
  const [reason,setReason] = useState(""), [error,setError] = useState(""), [notice,setNotice] = useState("");
  const mounted = useRef(true), generation = useRef(0), pending = useRef<AbortController | null>(null), working = useRef(false);
  const current = useCallback((request: number) => mounted.current && request === generation.current && useSession.getState().userId === owner && useSession.getState().role === role, [owner,role]);
  const read = useCallback(async (message = "") => {
    if (!owner || !mounted.current) return;
    pending.current?.abort(); const request = ++generation.current, controller = new AbortController(); pending.current = controller;
    working.current = true; setBusy(true); setVerified(false); setError(""); setNotice("");
    try {
      const response = await apiFetch(endpoint, { cache: "no-store", signal: AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]) });
      if (!current(request)) return;
      // An unreadable denial body must never retain the previous private state.
      if (response.status === 401 || response.status === 403) { setSnapshot(null); setError("Your operator access could not be verified. Sign in again before reading or changing intake controls."); return; }
      if (!response.ok) throw new Error("Saved intake controls are unavailable. Retry the read before making a change.");
      const saved = parseServiceIntakeSnapshot(await response.json());
      if (!current(request)) return;
      setSnapshot(saved); setVerified(true); setUncertain(false); setNotice(message);
    } catch { if (current(request)) { setSnapshot(null); setError("The saved intake controls could not be verified. Retry the read before making a change."); } }
    finally { if (current(request)) { working.current = false; setBusy(false); } }
  }, [owner,current]);
  const retire = useCallback(() => { generation.current++; pending.current?.abort(); }, []);
  useEffect(() => {
    mounted.current = true; queueMicrotask(() => { if (mounted.current) void read(); });
    return () => { mounted.current = false; retire(); };
  }, [read,retire]);
  const selected = snapshot?.controls.find(control => control.scope === scope);
  const global = snapshot?.controls.find(control => control.scope === "GLOBAL");
  const canChange = Boolean(owner && verified && selected && !busy && !uncertain);
  async function decide(event: React.FormEvent) {
    event.preventDefault(); if (!selected || !canChange || working.current) return;
    let body;
    try { body = parseServiceIntakeMutation({ scope, accepting: !selected.accepting, expectedRevision: selected.revision, reason }); }
    catch (e) { setError(e instanceof ServiceIntakeValidationError ? e.message : "Review the service and decision reason."); return; }
    const request = ++generation.current, controller = new AbortController(); pending.current = controller;
    working.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch(endpoint, { method: "PATCH", body: JSON.stringify(body), signal: AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]) });
      if (!current(request)) return;
      if (response.status === 401 || response.status === 403) { setSnapshot(null); setVerified(false); setError("Your operator access could not be verified. Sign in again before reading or changing intake controls."); return; }
      if (response.status === 409) { await read("A newer decision exists. The current saved switches are loaded; review them before submitting again."); return; }
      if (response.status === 400 || response.status === 422) {
        const data: unknown = await response.json();
        if (!current(request)) return;
        setError(data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : "Review the decision details before trying again."); return;
      }
      if (!response.ok) throw new Error("Unverified intake decision");
      const saved = parseServiceIntakeSnapshot(await response.json());
      if (!current(request)) return;
      const updated = saved.controls.find(control => control.scope === scope);
      if (!updated || updated.revision !== selected.revision + 1 || updated.accepting !== body.accepting || !updated.latestDecision || updated.latestDecision.reason !== body.reason || updated.latestDecision.previousAccepting !== selected.accepting) throw new Error("Unverified intake decision");
      setSnapshot(saved); setVerified(true); setUncertain(false); setReason(""); setNotice("Intake decision saved. The persisted switches below are current as of the recorded read.");
    } catch { if (current(request)) { setVerified(false); setUncertain(true); setError("The change outcome is unverified. Read saved switches before making another change. No automatic retry was sent."); } }
    finally { if (current(request)) { working.current = false; setBusy(false); } }
  }
  const effective = snapshot ? evaluateServiceIntake([scope],snapshot.controls) : null;
  return <div className="min-w-0 space-y-5">
    <header><h1 className="text-2xl font-semibold">Service intake</h1><p className="mt-2 text-sm text-muted">Stop new requests by service while existing work continues. These switches do not cancel existing requests or paid obligations. Continue fulfilling confirmed work under the existing payment and handover rules.</p></header>
    <div><label className="block text-sm" htmlFor="intake-scope">Service to review</label><select className="input-field mt-2" id="intake-scope" value={scope} onChange={event => { if (isServiceIntakeScope(event.target.value)) router.push("/admin/service-intake?scope=" + encodeURIComponent(event.target.value)); }}>{SERVICE_INTAKE_SCOPES.map(value => <option value={value} key={value}>{labels[value]}</option>)}</select></div>
    {!owner ? <p role="status" className="text-sm text-muted">Sign in with your operator account to read persisted intake controls.</p> : <>
      {busy && <p role="status" className="flex items-center gap-2 text-sm text-muted"><Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Reading or saving persisted intake controls…</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
      {uncertain && <p className="text-sm text-muted">The previous switch values are not proof of this change’s outcome. Changes remain locked until a successful read.</p>}
      <Button variant="outline" disabled={busy} onClick={() => void read("Saved switches reloaded. Review the recorded state before making a change.")}>Read saved switches</Button>
      {snapshot && selected && global && <>
        <section className="card-surface min-w-0 space-y-4 p-5" aria-label="Selected intake decision">
          <h2 className="text-lg font-semibold">{labels[scope]}</h2><p data-intake-effective={verified && !uncertain ? effective?.status : "UNVERIFIED"} className="text-sm font-semibold">{!verified || uncertain ? "Current intake needs a fresh read before another decision." : effective?.status === "PAUSED" ? "New intake is stopped by the saved switches." : "No stop is set by these switches. Other eligibility checks still apply."}</p>
          {!global.accepting && <p role="status" className="rounded-xl border border-danger/30 p-3 text-sm font-semibold">Global stop is in force for every service, including services whose individual switch is enabled.</p>}
          {selected.reviewStatus === "UNREVIEWED" && <p className="text-sm text-muted">This enabled revision-zero setting is the initial compatibility default. It is not a recorded operator review or a founder-approved pilot policy.</p>}
          <p className="text-xs text-muted">Decision applies to revision {selected.revision}. Enabling a service does not bypass a global stop, merchant hours, capacity, approvals, service areas, stock, payment-provider eligibility or payment verification.</p>
          <form onSubmit={event => void decide(event)} className="space-y-3"><div><label className="block text-sm" htmlFor="intake-decision-reason">Reason for this decision</label><textarea id="intake-decision-reason" className="input-field mt-2" style={{ minHeight: 96, paddingTop: 12, paddingBottom: 12 }} rows={3} minLength={10} maxLength={2000} required value={reason} disabled={!canChange} onChange={event => setReason(event.target.value)} /></div><Button type="submit" disabled={!canChange || (Array.from(reason.trim()).length < 10 || Array.from(reason.trim()).length > 1000)}>{selected.accepting ? scope === "GLOBAL" ? "Stop all new intake" : "Pause new intake" : scope === "GLOBAL" ? "Enable global switch" : "Enable intake switch"}</Button></form>
          <p className="text-xs text-muted">Only the selected persisted switch changes. There is no automatic retry after an interrupted save.</p>
        </section>
        <section className="card-surface min-w-0 space-y-4 p-5" aria-label="Saved intake switches">
          <h2 className="text-lg font-semibold">Saved switches</h2><p className="text-xs text-muted">Read {timestamp(snapshot.checkedAt)} South Africa. A switch permits review of new requests; it never establishes live availability or pilot approval.</p>
          <dl className="space-y-3">{SERVICE_INTAKE_SCOPES.map(value => { const row = snapshot.controls.find(control => control.scope === value)!; return <div className="flex flex-wrap justify-between gap-2 border-b border-border pb-3 text-sm" key={value}><dt>{labels[value]}</dt><dd className="text-right"><strong data-intake-scope={value} data-accepting={String(row.accepting)}>{row.accepting ? "Switch enabled" : "New intake paused"}</strong><span className="block text-xs text-muted">Revision {row.revision} · {row.reviewStatus === "UNREVIEWED" ? "Unreviewed compatibility default" : "Recorded operator decision"}</span></dd></div>; })}</dl>
        </section>
        <section className="card-surface min-w-0 space-y-3 p-5" aria-label="Latest intake decision"><h2 className="text-lg font-semibold">Latest decision for {labels[scope].toLowerCase()}</h2>
          {selected.latestDecision ? <><p className="text-sm">Revision {selected.latestDecision.revision} · {selected.latestDecision.previousAccepting ? "enabled" : "paused"} → {selected.latestDecision.accepting ? "enabled" : "paused"}</p><p className="break-words text-xs text-muted">Actor {selected.latestDecision.actorId} · {timestamp(selected.latestDecision.at)} South Africa</p><p className="whitespace-pre-wrap break-words text-sm">{selected.latestDecision.reason}</p><p className="text-xs text-muted">An operating switch decision is recorded; commercial and pilot approvals remain separate.</p></> : <p className="text-sm text-muted">No decision is recorded. No operator or founder approval is inferred from the initial switch value.</p>}
        </section>
      </>}
    </>}
  </div>;
}
function ServiceIntakeContent() {
  const owner = useSession(s => s.userId), role = useSession(s => s.role), search = useSearchParams();
  const hydrated = useSyncExternalStore(useCallback(notify => useSession.persist.onFinishHydration(notify),[]),() => useSession.persist.hasHydrated(),() => false);
  const scope = search.get("scope") ?? "GLOBAL";
  if (!hydrated) return <p role="status" className="text-sm text-muted">Loading your operator account…</p>;
  if (!isServiceIntakeScope(scope)) return <div className="space-y-3"><h1 className="text-2xl font-semibold">Service intake</h1><p role="alert" className="text-sm text-danger">This service scope is not supported.</p><Link className="text-sm text-primary underline" href="/admin/service-intake">Review the fixed service switches</Link></div>;
  return <OwnedServiceIntake key={`${owner}:${role}:${scope}`} owner={owner} role={role} scope={scope} />;
}
export default function ServiceIntakePage() {
  return <Suspense fallback={<p role="status" className="text-sm text-muted">Preparing service intake controls…</p>}><ServiceIntakeContent /></Suspense>;
}
