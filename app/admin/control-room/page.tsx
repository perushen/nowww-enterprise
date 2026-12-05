"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { AddressSearch } from "@/components/map/address-search";
import { CONTROL_ROOM_SERVICES, isService, type ControlRoomService } from "@/lib/control-room";
import { apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";

/**
 * The operator's Control Room: requests nobody has accepted first, then the
 * customers waiting for an identity check, then the responder organisations.
 *
 * Organisations are onboarded here region by region, with the fee for each
 * service taken from their own terms. Nothing is dispatched to one until it
 * is approved, as a separate step.
 */

type Org = {
  id: string; name: string; services: string[]; regionLabel: string; centreLat: number; centreLng: number;
  radiusKm: number; fees: Record<string, number>; psiraNumber: string | null; approvalStatus: string; approvalNote: string | null;
  members: { userId: string; name: string; email: string; active: boolean }[];
};
type OpenCase = {
  id: string; reference: string; service: string; urgency: string; status: string; place: string | null;
  responder: string | null; waitedSeconds: number; unanswered: boolean;
};
type Overview = {
  organisations: Org[];
  identityQueue: { id: string; name: string; email: string; createdAt: string }[];
  openCases: OpenCase[];
};
type Doc = { id: string; label: string; url: string | null; contentType: string };

const SERVICES = Object.entries(CONTROL_ROOM_SERVICES) as [ControlRoomService, { label: string; detail: string }][];
const label = (id: string) => (isService(id) ? CONTROL_ROOM_SERVICES[id].label : id);
const minutes = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)} min`);

export default function AdminControlRoomPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [docs, setDocs] = useState<Record<string, Doc[]>>({});
  const [memberEmail, setMemberEmail] = useState<Record<string, string>>({});
  const [endReason, setEndReason] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/api/admin/control-room", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Control Room could not be loaded.");
      setData(body); setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Control Room could not be loaded.");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 10_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  async function post(action: string, payload: Record<string, unknown>, key = action) {
    setBusy(key); setNotice("");
    try {
      const res = await apiFetch("/api/admin/control-room", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }),
      });
      const body = await res.json();
      if (!res.ok) { setNotice(body.error || "That did not work."); return false; }
      if (body.organisations) setData(body); else await load();
      return true;
    } catch {
      setNotice("No connection. Nothing was changed.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function openDocuments(userId: string) {
    setBusy(`docs:${userId}`); setNotice("");
    try {
      const res = await apiFetch(`/api/admin/approvals/documents?actor=CUSTOMER&id=${encodeURIComponent(userId)}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) { setNotice(body.error || "The documents could not be opened."); return; }
      setDocs((d) => ({ ...d, [userId]: body.documents }));
      if (body.remedy) setNotice(body.remedy);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Control Room</h1>
          <p className="text-sm text-muted">Requests for help, identity checks and responder organisations. Refreshes every 10 seconds.</p>
        </div>
        <button type="button" className="action-secondary" onClick={() => void load()}><RefreshCw size={16} aria-hidden /> Refresh</button>
      </header>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-foreground/10 p-3 text-sm">{notice}</p>}
      {!data && !error && <p role="status"><Loader2 className="inline animate-spin" size={16} aria-hidden /> Loading…</p>}

      {data && (
        <>
          <section aria-labelledby="cases-title" className="space-y-3">
            <h2 id="cases-title" className="text-lg font-semibold">Open requests ({data.openCases.length})</h2>
            {!data.openCases.length && <p className="text-sm text-muted">No open requests.</p>}
            {data.openCases.map((c) => (
              <article key={c.id} className={"rounded-2xl border p-4 " + (c.unanswered ? "border-danger bg-danger/[0.06]" : "border-foreground/10")}>
                <p className="font-semibold">
                  {c.unanswered && <span className="text-danger">Nobody has accepted · </span>}
                  {label(c.service)} · {c.urgency.toLowerCase()} · {c.status.replace("_", " ").toLowerCase()}
                </p>
                <p className="text-sm text-muted">{c.reference} · waiting {minutes(c.waitedSeconds)} · {c.place ?? "place not named"}{c.responder ? ` · ${c.responder}` : ""}</p>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <input className="input-field max-w-sm" placeholder="Reason, for the record" value={endReason[c.id] ?? ""}
                    onChange={(e) => setEndReason((r) => ({ ...r, [c.id]: e.target.value }))} />
                  <button type="button" className="action-secondary" disabled={busy !== null}
                    onClick={() => void post("end_case", { caseId: c.id, status: "CLOSED", reason: endReason[c.id] }, `end:${c.id}`)}>Close</button>
                  {c.status !== "ARRIVED" && (
                    <button type="button" className="action-secondary" disabled={busy !== null}
                      onClick={() => void post("end_case", { caseId: c.id, status: "CANCELLED", reason: endReason[c.id] }, `end:${c.id}`)}>Cancel</button>
                  )}
                </div>
              </article>
            ))}
          </section>

          <section aria-labelledby="identity-title" className="space-y-3">
            <h2 id="identity-title" className="text-lg font-semibold">Identity checks waiting ({data.identityQueue.length})</h2>
            <p className="text-sm text-muted">Open both documents, check the selfie shows the same person holding the same ID, then confirm. Confirming is refused until both have been opened.</p>
            {data.identityQueue.map((u) => (
              <article key={u.id} className="rounded-2xl border border-foreground/10 p-4">
                <p className="font-semibold">{u.name} <span className="text-sm font-normal text-muted">{u.email}</span></p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="action-secondary" disabled={busy !== null} onClick={() => void openDocuments(u.id)}>Open documents</button>
                  <button type="button" className="action-primary" disabled={busy !== null} onClick={() => void post("verify_identity", { userId: u.id }, `verify:${u.id}`)}>Confirm identity</button>
                </div>
                {docs[u.id] && (
                  <ul className="mt-2 grid gap-1 text-sm">
                    {docs[u.id].map((d) => <li key={d.id}>{d.url ? <a className="underline" href={d.url} target="_blank" rel="noreferrer">{d.label}</a> : `${d.label} (link refused)`}</li>)}
                  </ul>
                )}
              </article>
            ))}
          </section>

          <section aria-labelledby="orgs-title" className="space-y-3">
            <h2 id="orgs-title" className="text-lg font-semibold">Responder organisations ({data.organisations.length})</h2>
            {data.organisations.map((o) => (
              <article key={o.id} className="rounded-2xl border border-foreground/10 p-4 space-y-2">
                <p className="font-semibold">{o.name} <span className="text-sm font-normal text-muted">· {o.approvalStatus.toLowerCase()} · {o.regionLabel}, {o.radiusKm} km</span></p>
                <p className="text-sm">{o.services.map((s) => `${label(s)} ${typeof o.fees?.[s] === "number" ? formatZar(o.fees[s] / 100) : "(no fee)"}`).join(" · ")}</p>
                {o.psiraNumber && <p className="text-sm text-muted">PSIRA {o.psiraNumber}</p>}
                {o.approvalNote && <p className="text-sm text-muted">Note: {o.approvalNote}</p>}
                <div className="flex flex-wrap gap-2">
                  {o.approvalStatus !== "APPROVED" && <button type="button" className="action-primary" disabled={busy !== null} onClick={() => void post("decide_organisation", { orgId: o.id, decision: "APPROVED" })}>Approve</button>}
                  {o.approvalStatus === "APPROVED" && <button type="button" className="action-secondary" disabled={busy !== null} onClick={() => {
                    const note = window.prompt("Why is this organisation being suspended?");
                    if (note) void post("decide_organisation", { orgId: o.id, decision: "SUSPENDED", note });
                  }}>Suspend</button>}
                </div>
                <div>
                  <p className="text-sm font-medium">Staff</p>
                  <ul className="text-sm">
                    {o.members.map((m) => (
                      <li key={m.userId} className="flex flex-wrap items-center gap-2">
                        {m.name} · {m.email}{m.active ? "" : " (removed)"}
                        {m.active && <button type="button" className="underline text-muted" disabled={busy !== null} onClick={() => void post("remove_member", { orgId: o.id, userId: m.userId })}>Remove</button>}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input className="input-field max-w-xs" type="email" placeholder="Their NOWWW sign-in email" value={memberEmail[o.id] ?? ""}
                      onChange={(e) => setMemberEmail((m) => ({ ...m, [o.id]: e.target.value }))} />
                    <button type="button" className="action-secondary" disabled={busy !== null}
                      onClick={async () => { if (await post("add_member", { orgId: o.id, email: memberEmail[o.id] })) setMemberEmail((m) => ({ ...m, [o.id]: "" })); }}>Add staff</button>
                  </div>
                </div>
              </article>
            ))}
          </section>

          <NewOrganisation busy={busy !== null} onCreate={(payload) => post("create_organisation", payload)} />
        </>
      )}
    </div>
  );
}

/** Onboard an organisation. Every service it provides needs its own fee, from the organisation's terms. */
function NewOrganisation({ busy, onCreate }: { busy: boolean; onCreate: (payload: Record<string, unknown>) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [regionLabel, setRegionLabel] = useState("");
  const [address, setAddress] = useState("");
  const [centre, setCentre] = useState<{ lat: number; lng: number } | null>(null);
  const [radiusKm, setRadiusKm] = useState("15");
  const [fees, setFees] = useState<Partial<Record<ControlRoomService, string>>>({});
  const [psira, setPsira] = useState("");
  const chosen = SERVICES.filter(([id]) => fees[id] !== undefined).map(([id]) => id);

  async function create() {
    const ok = await onCreate({
      name, regionLabel, centreLat: centre?.lat, centreLng: centre?.lng, radiusKm: Number(radiusKm),
      services: chosen,
      fees: Object.fromEntries(chosen.map((id) => [id, Math.round(Number(fees[id]) * 100)])),
      psiraNumber: psira,
    });
    if (ok) { setName(""); setRegionLabel(""); setAddress(""); setCentre(null); setFees({}); setPsira(""); }
  }

  return (
    <section aria-labelledby="new-org" className="rounded-2xl border border-foreground/10 p-4 space-y-3">
      <h2 id="new-org" className="text-lg font-semibold">Onboard an organisation</h2>
      <p className="text-sm text-muted">It starts waiting for approval. Approve it once its details, fees and registration are checked.</p>
      <label className="block text-sm">Name<input className="input-field" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-sm">Area name, as responders say it<input className="input-field" value={regionLabel} onChange={(e) => setRegionLabel(e.target.value)} placeholder="Durban North" /></label>
      <AddressSearch label="Centre of the area it covers" allowCurrentLocation={false} value={address}
        onChange={(v) => { setAddress(v); setCentre(null); }} onSelect={(p) => setCentre({ lat: p.lat, lng: p.lng })} placeholder="Their base or the middle of their area" />
      <label className="block text-sm">Radius covered, km<input className="input-field max-w-[8rem]" type="number" min={1} max={200} value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} /></label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Services and the fee for each (rand, from their terms)</legend>
        {SERVICES.map(([id, s]) => (
          <div key={id} className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2 min-w-[10rem]">
              <input type="checkbox" checked={fees[id] !== undefined}
                onChange={(e) => setFees((f) => { const next = { ...f }; if (e.target.checked) next[id] = ""; else delete next[id]; return next; })} />
              {s.label}
            </label>
            {fees[id] !== undefined && (
              <input className="input-field max-w-[9rem]" type="number" min={0} step="0.01" aria-label={`Fee for ${s.label} in rand`}
                value={fees[id]} onChange={(e) => setFees((f) => ({ ...f, [id]: e.target.value }))} placeholder="R" />
            )}
          </div>
        ))}
      </fieldset>
      {chosen.includes("SECURITY") && (
        <label className="block text-sm">PSIRA registration number<input className="input-field max-w-xs" value={psira} onChange={(e) => setPsira(e.target.value)} /></label>
      )}
      <button type="button" className="action-primary" disabled={busy || !centre || !name || !chosen.length || chosen.some((id) => fees[id] === "")} onClick={() => void create()}>
        Add organisation
      </button>
    </section>
  );
}
