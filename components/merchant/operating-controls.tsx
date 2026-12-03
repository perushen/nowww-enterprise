"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch, useSession } from "@/lib/store";
import { parseMerchantOperatingPolicy, parseMerchantOperatingMutation, MerchantOperatingValidationError, type MerchantOperatingMutation, type MerchantOperatingSnapshotDTO } from "@/lib/merchant-operating-policy";

const statuses = ["PAUSED", "UNKNOWN", "POLICY_REQUIRED", "INVALID_POLICY", "CLOSED", "AT_CAPACITY", "OVER_ORDER_LIMIT", "OPEN"];
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
/** Validate the display/compare-and-set boundary, using the shared policy parser. */
export function readOperatingSnapshot(value: unknown): MerchantOperatingSnapshotDTO {
  if (!object(value) || typeof value.vendorId !== "string" || !value.vendorId || typeof value.businessName !== "string" || typeof value.approvalStatus !== "string" || typeof value.proposalOnly !== "boolean" || !Array.isArray(value.services) || !value.services.every(service => typeof service === "string") || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || typeof value.acceptingOrders !== "boolean" || !Number.isSafeInteger(value.activeOrders) || Number(value.activeOrders) < 0 || !object(value.evaluation)) throw new Error("The persisted operating settings could not be verified. Reload before making a change.");
  const e = value.evaluation;
  if (typeof e.status !== "string" || !statuses.includes(e.status) || typeof e.reason !== "string" || typeof e.canAcceptNewOrders !== "boolean" || typeof e.evaluatedAt !== "string" || !Number.isFinite(Date.parse(e.evaluatedAt)) || typeof e.localDate !== "string" || typeof e.localTime !== "string" || ![e.policyRequired,e.policyConfigured,e.policyValid].every(v => typeof v === "boolean") || e.activeOrders !== value.activeOrders || ![e.maxActiveOrders,e.maxOrderCents].every(v => v === null || Number.isSafeInteger(v) && Number(v) > 0)) throw new Error("The operating check could not be verified. Reload before making a change.");
  if (value.policy !== null) {
    const policy = parseMerchantOperatingPolicy(value.policy);
    if (!e.policyValid || policy.maxActiveOrders !== e.maxActiveOrders || policy.maxOrderCents !== e.maxOrderCents) throw new Error("The approved limits could not be verified.");
  } else if (e.policyValid) throw new Error("The approved policy could not be verified.");
  if (value.recentDecisions !== undefined && (!Array.isArray(value.recentDecisions) || value.recentDecisions.length > 10 || !value.recentDecisions.every(item => object(item) && [item.id,item.actorId,item.actorRole,item.reason].every(field => typeof field === "string") && Number.isSafeInteger(item.revision) && typeof item.at === "string" && Number.isFinite(Date.parse(item.at)) && object(item.changes) && typeof item.changes.policyChanged === "boolean" && (item.changes.acceptingOrders === undefined || object(item.changes.acceptingOrders) && typeof item.changes.acceptingOrders.from === "boolean" && typeof item.changes.acceptingOrders.to === "boolean")))) throw new Error("The operating decisions could not be verified.");
  return value as MerchantOperatingSnapshotDTO;
}

/** Read recovery is deliberate. A timeout never retries a consequential change. */
export function useOperatingResource(admin: boolean, vendorId = "") {
  const owner = useSession(s => s.userId), role = useSession(s => s.role);
  const [records, setRecords] = useState<MerchantOperatingSnapshotDTO[] | null>(null);
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [verified, setVerified] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [truncated, setTruncated] = useState(false);
  const active = useRef(true), generation = useRef(0), pending = useRef<AbortController | null>(null), working = useRef(false);
  const current = useCallback((revision: number) => active.current && revision === generation.current && useSession.getState().userId === owner && useSession.getState().role === role, [owner, role]);
  const endpoint = admin ? "/api/admin/merchant-operations" : "/api/vendors/operations";
  const load = useCallback(async (message = "") => {
    if (!owner || !active.current) return;
    pending.current?.abort(); const request = ++generation.current, controller = new AbortController(); pending.current = controller;
    working.current = true; setBusy(true); setError(""); setVerified(false);
    try {
      const res = await apiFetch(endpoint + (admin && vendorId ? "?vendorId=" + encodeURIComponent(vendorId) : ""), { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
      if (!current(request)) return;
      if (res.status === 401 || res.status === 403) { setRecords(null); setNotice(""); setError("Your access could not be verified. Sign in again before viewing or changing operating settings."); return; }
      let data: unknown;
      try { data = await res.json(); } catch { throw new Error("The persisted settings response could not be read. Reload before making a change."); }
      if (!current(request)) return;
      if (!res.ok) throw new Error(object(data) && typeof data.error === "string" ? data.error : "Persisted settings could not be loaded. Please retry the read.");
      let rows: MerchantOperatingSnapshotDTO[];
      if (admin) {
        if (!object(data) || !Array.isArray(data.merchants) || typeof data.truncated !== "boolean") throw new Error("The merchant response could not be verified. Reload before making a change.");
        rows = data.merchants.map(readOperatingSnapshot); setTruncated(data.truncated);
        if (vendorId && rows.some(row => row.vendorId !== vendorId)) throw new Error("The response did not match the selected merchant.");
      } else rows = [readOperatingSnapshot(data)];
      setRecords(rows); setVerified(true); setUncertain(false); setNotice(message);
    } catch (e) { if (current(request)) { setRecords(null); setNotice(""); setError(e instanceof Error ? e.message : "Persisted settings could not be loaded. Please retry the read."); } }
    finally { if (current(request)) { working.current = false; setBusy(false); } }
  }, [owner, endpoint, admin, vendorId, current]);
  const retirePending = useCallback(() => { generation.current++; pending.current?.abort(); }, []);
  useEffect(() => {
    active.current = true; queueMicrotask(() => { if (active.current) void load(); });
    return () => { active.current = false; retirePending(); };
  }, [load, retirePending]);
  async function mutate(body: MerchantOperatingMutation) {
    if (!owner || working.current || !verified || uncertain) return false;
    try { body = parseMerchantOperatingMutation(body, admin); }
    catch (e) { setError(e instanceof MerchantOperatingValidationError ? e.message : "Check the operating decision details."); return false; }
    const row = records?.find(row => !admin || row.vendorId === body.vendorId);
    if (!row || row.revision !== body.expectedRevision) return false;
    const request = ++generation.current, controller = new AbortController(); pending.current = controller;
    working.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const res = await apiFetch(endpoint, { method: "PATCH", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]), body: JSON.stringify(body) });
      if (!current(request)) return false;
      if (res.status === 401 || res.status === 403) { setRecords(null); setVerified(false); setError("Your access could not be verified. Sign in again before viewing or changing operating settings."); return false; }
      if (res.status === 409) { await load("Settings changed elsewhere. The current revision is loaded; review it before submitting again."); return false; }
      const data: unknown = await res.json();
      if (!current(request)) return false;
      if (res.status === 400 || res.status === 422) { setError(object(data) && typeof data.error === "string" ? data.error : "Check the decision details before trying again."); return false; }
      if (!res.ok) throw new Error("Unverified update");
      const saved = readOperatingSnapshot(data);
      if (saved.vendorId !== row.vendorId || saved.revision <= row.revision) throw new Error("Unverified update");
      setRecords(previous => previous?.map(item => item.vendorId === saved.vendorId ? saved : item) ?? [saved]);
      setVerified(true); setUncertain(false); setNotice("Persisted operating settings saved. Other eligibility checks still apply.");
      if (admin) await load("Persisted operating settings saved. Current settings and recent decisions reloaded.");
      return true;
    } catch { if (current(request)) { setUncertain(true); setVerified(false); setError("The update outcome is unverified. Reload persisted settings before making another change. No automatic retry was sent."); } return false; }
    finally { if (current(request)) { working.current = false; setBusy(false); } }
  }
  return { records, busy, uncertain, error, notice, truncated, load, mutate, canMutate: Boolean(owner && verified && !busy && !uncertain) };
}

const labels: Record<string, string> = { PAUSED: "New orders paused", UNKNOWN: "Hours and limits unverified", POLICY_REQUIRED: "Approved operating policy required", INVALID_POLICY: "Operating policy needs review", CLOSED: "Outside approved ordering hours", AT_CAPACITY: "At approved order capacity", OVER_ORDER_LIMIT: "Above the approved order limit", OPEN: "Within approved hours and capacity" };
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function OperatingFacts({ snapshot }: { snapshot: MerchantOperatingSnapshotDTO }) {
  const e = snapshot.evaluation;
  return <div className="space-y-3 text-sm">
    <p className="font-semibold" data-operating-status={e.status}>{labels[e.status]}</p><p className="text-muted">{e.reason}</p>
    <dl className="grid gap-3 sm:grid-cols-2">
      <div><dt className="text-muted">New-order switch</dt><dd>{snapshot.acceptingOrders ? "Accepting enabled — other checks apply" : "Paused"}</dd></div>
      <div><dt className="text-muted">Approval / storefront</dt><dd>{snapshot.approvalStatus} · {snapshot.proposalOnly ? "Pilot proposal; ordering is not activated" : "Standard storefront; eligibility is checked separately"}</dd></div>
      <div><dt className="text-muted">Active orders</dt><dd>{snapshot.activeOrders}{e.maxActiveOrders === null ? " · approved capacity unknown" : ` / ${e.maxActiveOrders} approved capacity`}</dd></div>
      <div><dt className="text-muted">Maximum order total</dt><dd>{e.maxOrderCents === null ? "Not approved" : `${(e.maxOrderCents / 100).toLocaleString("en-ZA", { style: "currency", currency: "ZAR" })} including delivery`}</dd></div>
    </dl>
    <p className="text-xs text-muted">All unfinished orders, including unpaid orders, count toward capacity until completed or cancelled.</p>
    <p className="text-xs text-muted">Checked {new Date(e.evaluatedAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })} South Africa · revision {snapshot.revision}.</p>
    {snapshot.policy && <details className="rounded-xl border border-border p-3"><summary className="min-h-11 cursor-pointer py-2">View approved hours and limits</summary><dl className="mt-3 space-y-2">{days.map((day,index) => <div className="flex flex-wrap justify-between gap-2" key={day}><dt>{day}</dt><dd>{snapshot.policy!.weekly[String(index)].map(interval => `${interval.open}–${interval.close}`).join(", ") || "Closed"}</dd></div>)}</dl><p className="mt-3 text-xs text-muted">Africa/Johannesburg. Public holidays are closed unless an explicit dated override is approved. Special proclaimed dates need operator review.</p>{Object.keys(snapshot.policy.overrides).length > 0 && <ul className="mt-3 space-y-2">{Object.entries(snapshot.policy.overrides).sort(([a],[b]) => a.localeCompare(b)).map(([date,intervals]) => <li key={date}>{date}: {intervals.map(interval => `${interval.open}–${interval.close}`).join(", ") || "Closed"}</li>)}</ul>}</details>}
  </div>;
}

export function OperatingResourceStatus({ resource }: { resource: ReturnType<typeof useOperatingResource> }) {
  return <>
    {resource.busy && <p role="status" className="flex items-center gap-2 text-sm text-muted"><Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Loading persisted operating settings…</p>}
    {resource.error && <p role="alert" className="text-sm text-danger">{resource.error}</p>}
    {resource.notice && <p role="status" className="text-sm text-primary">{resource.notice}</p>}
    {resource.uncertain && <p className="text-sm text-muted">Displayed settings are the last verified state. New changes are locked until a successful read.</p>}
    <Button variant="outline" disabled={resource.busy} onClick={() => void resource.load("Persisted operating settings reloaded. Review the current state before changing it.")}>Reload persisted settings</Button>
  </>;
}

export function MerchantOperatingControls() {
  const owner = useSession(s => s.userId), role = useSession(s => s.role);
  return <OwnedMerchantControls key={`${owner}:${role}`} owner={owner} />;
}
function OwnedMerchantControls({ owner }: { owner: string }) {
  const resource = useOperatingResource(false), [reason,setReason] = useState("");
  const row = resource.records?.[0];
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (!row) return;
    if (await resource.mutate({ expectedRevision: row.revision, acceptingOrders: !row.acceptingOrders, reason: reason.trim() })) setReason("");
  }
  return <section className="card-surface min-w-0 space-y-4 p-5" aria-label="Store operating controls">
    <h2 className="text-lg font-semibold">New orders and operating limits</h2>
    <p className="text-sm text-muted">Pausing stops new commitments. Existing confirmed orders still need preparation, collection or delivery; keep handling them below.</p>
    {!owner ? <p className="text-sm text-muted">Sign in to read your store’s persisted operating settings.</p> : <>
      <OperatingResourceStatus resource={resource} />
      {row && <><OperatingFacts snapshot={row} /><form className="space-y-3" onSubmit={event => void submit(event)}><label className="block text-sm" htmlFor="merchant-operating-reason">Reason for {row.acceptingOrders ? "pausing" : "resuming"} new orders</label><textarea className="input-field" id="merchant-operating-reason" required minLength={10} maxLength={1000} value={reason} disabled={!resource.canMutate} onChange={event => setReason(event.target.value)} /><Button type="submit" disabled={!resource.canMutate || Array.from(reason.trim()).length < 10}>{row.acceptingOrders ? "Pause new orders" : "Resume new orders"}</Button></form><p className="text-xs text-muted">Resuming changes only the new-order switch. It cannot approve your account, activate a pilot proposal, change approved hours or bypass stock, payment, service-area and capacity checks.</p></>}
    </>}
  </section>;
}
