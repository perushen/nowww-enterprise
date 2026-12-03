"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/store";
import { MerchantOperatingValidationError, parseMerchantOperatingPolicy, type MerchantOperatingInterval, type MerchantOperatingSnapshotDTO } from "@/lib/merchant-operating-policy";
import { OperatingFacts, OperatingResourceStatus, useOperatingResource } from "@/components/merchant/operating-controls";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const emptyWeek = () => Object.fromEntries(days.map((_, index) => [String(index), [] as MerchantOperatingInterval[]]));
type DatedHours = { date: string; intervals: MerchantOperatingInterval[] };

function HoursEditor({ label, intervals, disabled, onChange }: { label: string; intervals: MerchantOperatingInterval[]; disabled: boolean; onChange: (next: MerchantOperatingInterval[]) => void }) {
  return <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-xl border border-border p-3"><legend className="px-1 text-sm font-semibold">{label}</legend>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={intervals.length === 0} onChange={event => onChange(event.target.checked ? [] : [{ open: "", close: "" }])} /> Closed</label>
    {intervals.map((interval,index) => <div className="grid min-w-0 gap-3 sm:grid-cols-[1fr_1fr_auto]" key={index}>
      <label className="min-w-0 text-sm">{label} opening {index + 1}<input className="input-field mt-1" type="time" value={interval.open} required onChange={event => onChange(intervals.map((row,i) => i === index ? { ...row, open: event.target.value } : row))} /></label>
      <label className="min-w-0 text-sm">{label} closing {index + 1}<input className="input-field mt-1" placeholder="HH:mm or 24:00" maxLength={5} value={interval.close} required onChange={event => onChange(intervals.map((row,i) => i === index ? { ...row, close: event.target.value } : row))} /></label>
      <Button variant="outline" className="sm:self-end" onClick={() => onChange(intervals.filter((_,i) => i !== index))}>Remove interval<span className="sr-only"> {label} {index + 1}</span></Button>
    </div>)}
    {intervals.length > 0 && <Button variant="outline" onClick={() => onChange([...intervals, { open: "", close: "" }])}>Add interval<span className="sr-only"> for {label}</span></Button>}
  </fieldset>;
}

function PolicyEditor({ snapshot, resource }: { snapshot: MerchantOperatingSnapshotDTO; resource: ReturnType<typeof useOperatingResource> }) {
  const [weekly,setWeekly] = useState(() => snapshot.policy?.weekly ?? emptyWeek());
  const [overrides,setOverrides] = useState<DatedHours[]>(() => Object.entries(snapshot.policy?.overrides ?? {}).map(([date,intervals]) => ({ date, intervals })));
  const [capacity,setCapacity] = useState(snapshot.policy ? String(snapshot.policy.maxActiveOrders) : "");
  const [limit,setLimit] = useState(snapshot.policy ? String(snapshot.policy.maxOrderCents) : "");
  const [reason,setReason] = useState(""), [error,setError] = useState("");
  async function save(event: React.FormEvent) {
    event.preventDefault(); setError("");
    try {
      if (new Set(overrides.map(row => row.date)).size !== overrides.length) throw new MerchantOperatingValidationError("Each override date must appear once. Review the duplicate dates.");
      const policy = parseMerchantOperatingPolicy({ version: 1, timeZone: "Africa/Johannesburg", weekly, overrides: Object.fromEntries(overrides.map(row => [row.date,row.intervals])), maxActiveOrders: Number(capacity), maxOrderCents: Number(limit) });
      await resource.mutate({ vendorId: snapshot.vendorId, expectedRevision: snapshot.revision, reason: reason.trim(), policy });
    } catch (e) { setError(e instanceof MerchantOperatingValidationError ? e.message : "The policy could not be verified. Check every day and the limits."); }
  }
  return <form className="min-w-0 space-y-5" onSubmit={event => void save(event)} aria-label="Approve merchant operating policy">
    <h2 className="text-lg font-semibold">Review approved hours and order limits</h2>
    <p className="text-sm text-muted">Use the merchant’s agreed hours and staffed capacity. A new draft starts with all seven days closed and no limits entered; it is not an operating agreement.</p>
    <p className="text-xs text-muted">Africa/Johannesburg. Use separate intervals for a break, and split overnight opening at midnight (24:00). Public holidays remain closed unless an explicit dated override is approved. Review special proclaimed dates separately.</p>
    <fieldset className="min-w-0 space-y-3" disabled={!resource.canMutate}><legend className="mb-3 text-sm font-semibold">Weekly schedule — every day is explicit</legend>{days.map((day,index) => <HoursEditor key={day} label={day} intervals={weekly[String(index)]} disabled={!resource.canMutate} onChange={intervals => setWeekly(previous => ({ ...previous, [String(index)]: intervals }))} />)}</fieldset>
    <fieldset className="min-w-0 space-y-4" disabled={!resource.canMutate}><legend className="mb-3 text-sm font-semibold">Dated overrides</legend>
      {overrides.length === 0 && <p className="text-sm text-muted">No dated overrides in this draft.</p>}
      {overrides.map((row,index) => <div className="min-w-0 space-y-3 rounded-xl border border-border p-3" key={index}><label className="block text-sm">Override date {index + 1}<input className="input-field mt-1" type="date" value={row.date} required onChange={event => setOverrides(previous => previous.map((item,i) => i === index ? { ...item, date: event.target.value } : item))} /></label><HoursEditor label={`Override ${index + 1}`} intervals={row.intervals} disabled={!resource.canMutate} onChange={intervals => setOverrides(previous => previous.map((item,i) => i === index ? { ...item, intervals } : item))} /><Button variant="outline" onClick={() => setOverrides(previous => previous.filter((_,i) => i !== index))}>Remove override {index + 1}</Button></div>)}
      <Button variant="outline" onClick={() => setOverrides(previous => [...previous,{ date: "", intervals: [] }])}>Add dated override</Button>
    </fieldset>
    <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={!resource.canMutate}><legend className="mb-3 text-sm font-semibold">Agreed limits</legend>
      <label className="block min-w-0 text-sm">Maximum active orders<input className="input-field mt-1" type="number" min={1} step={1} required value={capacity} onChange={event => setCapacity(event.target.value)} /></label>
      <label className="block min-w-0 text-sm">Maximum order total (ZAR cents)<input className="input-field mt-1" type="number" min={1} step={1} required value={limit} onChange={event => setLimit(event.target.value)} /></label>
      <p className="text-xs text-muted sm:col-span-2">100 cents = R1. The order limit includes delivery. All unfinished orders, including unpaid orders, use capacity until completed or cancelled.</p>
    </fieldset>
    <label className="block text-sm" htmlFor="operating-policy-reason">Reason and approval reference<textarea id="operating-policy-reason" className="input-field mt-1" required minLength={10} maxLength={1000} disabled={!resource.canMutate} value={reason} onChange={event => setReason(event.target.value)} /></label>
    {error && <p className="text-sm text-danger" role="alert">{error}</p>}
    <Button type="submit" disabled={!resource.canMutate || Array.from(reason.trim()).length < 10}>Save approved operating policy</Button>
    <p className="text-xs text-muted">This records an operating policy only. It does not approve a merchant account, activate a pilot proposal or enable a payment provider.</p>
  </form>;
}

function OperatingDecisions({ snapshot }: { snapshot: MerchantOperatingSnapshotDTO }) {
  const decisions = snapshot.recentDecisions;
  return <section className="space-y-3" aria-label="Recent operating decisions"><h2 className="text-lg font-semibold">Recent operating decisions</h2>
    {!decisions?.length ? <p className="text-sm text-muted">No operating decisions returned for this selected merchant.</p> : <ol className="space-y-3">{decisions.map(decision => <li className="rounded-xl border border-border p-3 text-sm" key={decision.id}><p className="font-semibold">Revision {decision.revision} · {decision.actorRole}</p><p className="break-words text-xs text-muted">Actor {decision.actorId} · {new Date(decision.at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })} South Africa</p><p className="mt-2">{decision.changes.acceptingOrders ? `New orders ${decision.changes.acceptingOrders.from ? "enabled" : "paused"} → ${decision.changes.acceptingOrders.to ? "enabled" : "paused"}. ` : ""}{decision.changes.policyChanged ? "Operating policy changed." : "Operating decision recorded."}</p><p className="mt-2 whitespace-pre-wrap break-words">{decision.reason}</p></li>)}</ol>}
    <p className="text-xs text-muted">Latest ten recorded decisions for this selected merchant. This view does not show previous policy snapshots.</p>
  </section>;
}
function SelectedMerchant({ vendorId }: { vendorId: string }) {
  const resource = useOperatingResource(true,vendorId), [decisionReason,setDecisionReason] = useState("");
  const row = resource.records?.[0];
  return <div className="min-w-0 space-y-5"><OperatingResourceStatus resource={resource} />
    {resource.records?.length === 0 && <p className="text-sm text-muted">No merchant was returned for this ID.</p>}
    {row && <><section className="card-surface min-w-0 space-y-4 p-5"><h2 className="break-words text-xl font-semibold">{row.businessName}</h2><p className="break-words text-xs text-muted">Merchant {row.vendorId}</p><OperatingFacts snapshot={row} /><p className="text-sm text-muted">Existing confirmed obligations continue when new orders are paused. Keep preparing, collecting and delivering them.</p>
      <label className="block text-sm" htmlFor="operating-admin-reason">Reason for switch or policy removal<textarea id="operating-admin-reason" className="input-field mt-1" minLength={10} maxLength={1000} disabled={!resource.canMutate} value={decisionReason} onChange={event => setDecisionReason(event.target.value)} /></label>
      <div className="flex flex-wrap gap-3"><Button disabled={!resource.canMutate || Array.from(decisionReason.trim()).length < 10} onClick={() => void resource.mutate({ vendorId: row.vendorId, expectedRevision: row.revision, reason: decisionReason.trim(), acceptingOrders: !row.acceptingOrders })}>{row.acceptingOrders ? "Pause new orders" : "Resume new orders"}</Button><Button variant="outline" disabled={!resource.canMutate || Array.from(decisionReason.trim()).length < 10 || !row.evaluation.policyConfigured} onClick={() => void resource.mutate({ vendorId: row.vendorId, expectedRevision: row.revision, reason: decisionReason.trim(), policy: null })}>Clear operating policy</Button></div>
      <p className="text-xs text-muted">Removing a policy is not permission to trade. The configured policy requirement and all other admission checks continue to apply.</p>
    </section><section className="card-surface min-w-0 p-5"><PolicyEditor key={`${row.vendorId}:${row.revision}`} snapshot={row} resource={resource} /></section><section className="card-surface min-w-0 p-5"><OperatingDecisions snapshot={row} /></section></>}
  </div>;
}
function MerchantDirectory() {
  const resource = useOperatingResource(true), router = useRouter();
  return <div className="space-y-4"><OperatingResourceStatus resource={resource} />{resource.records && <><ul className="space-y-3">{resource.records.map(row => <li className="card-surface flex flex-wrap items-center justify-between gap-3 p-4" key={row.vendorId}><div className="min-w-0"><p className="break-words font-semibold">{row.businessName}</p><p className="text-xs text-muted">{row.approvalStatus} · {row.acceptingOrders ? "Accepting switch enabled" : "Paused"} · {row.activeOrders} active</p></div><Button variant="outline" onClick={() => router.push("/admin/merchant-operations?vendorId=" + encodeURIComponent(row.vendorId))}>Review merchant<span className="sr-only"> {row.businessName}</span></Button></li>)}</ul>{resource.records.length === 0 && <p className="text-sm text-muted">No merchants returned.</p>}{resource.truncated && <p className="text-sm text-muted">This list is limited. Enter the exact merchant ID to review a merchant outside this list.</p>}</>}</div>;
}
function OwnedAdminOperations({ owner, target }: { owner: string; target: string }) {
  const router = useRouter(), [draft,setDraft] = useState(target), [error,setError] = useState("");
  return <div className="min-w-0 space-y-6"><header><h1 className="text-2xl font-semibold">Merchant operating controls</h1><p className="mt-2 text-sm text-muted">Review agreed hours, order capacity and new-order pauses. Approval, storefront activation, inventory, service area and payment eligibility remain separate.</p></header>
    {!owner ? <p role="status" className="text-sm text-muted">Sign in with your operator account to review merchant operating controls.</p> : <><form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); const selected = draft.trim(); if (!/^[a-zA-Z0-9_-]{1,200}$/.test(selected)) { setError("Enter a valid merchant ID."); return; } setError(""); router.push("/admin/merchant-operations?vendorId=" + encodeURIComponent(selected)); }}><label className="min-w-0 w-full text-sm sm:flex-1" htmlFor="operating-target">Merchant ID<input id="operating-target" className="input-field mt-1" value={draft} maxLength={200} onChange={event => setDraft(event.target.value)} /></label><Button type="submit">Load merchant</Button><Button variant="outline" onClick={() => router.push("/admin/merchant-operations")}>Browse merchants</Button></form>{error && <p role="alert" className="text-sm text-danger">{error}</p>}{target ? <SelectedMerchant key={target} vendorId={target} /> : <MerchantDirectory />}</>}
  </div>;
}
function AdminOperationsPageContent() {
  const owner = useSession(s => s.userId), role = useSession(s => s.role), search = useSearchParams();
  const target = search.get("vendorId")?.trim() || "";
  return <OwnedAdminOperations key={`${owner}:${role}:${target}`} owner={owner} target={target} />;
}
export default function MerchantOperationsPage() {
  return <Suspense fallback={<p role="status" className="text-sm text-muted">Preparing merchant operating controls…</p>}><AdminOperationsPageContent /></Suspense>;
}
