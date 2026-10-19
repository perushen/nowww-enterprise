"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApplicationDocuments, type Uploads } from "@/components/admin/application-documents";
import { ConfirmPickup, GoLivePanel } from "@/components/admin/go-live-panel";
import type { DriverDocumentExpirySummary } from "@/lib/document-expiry-contract";
import { useSession, apiFetch } from "@/lib/store";
import { typeLabel } from "@/components/admin/labels";

type Approval = "DRAFT" | "SUBMITTED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "SUSPENDED";

type Person = { name: string; email: string; phone: string };

type Merchant = {
  id: string;
  businessName: string;
  services: string[];
  approvalStatus: Approval;
  approvalNote: string | null;
  approvalUpdatedAt: string;
  user: Person;
  _count: { products: number };
  /** A pilot proposal: listed before the business agreed to supply. */
  proposalOnly?: boolean;
  /** Someone stood at the shop door and checked the pin. Cleared when it moves. */
  pickupVerified?: boolean;
  declarations: Declarations;
  uploads: Uploads | null;
};

type DeclaredItem = { id: string; label: string; required: boolean; declared: boolean };
type Declarations = {
  items: DeclaredItem[];
  missingRequired: string[];
  safetyAccepted: boolean | null;
  submittedAt: string | null;
  city: string | null;
};

type Driver = {
  id: string;
  documentExpiry?: DriverDocumentExpirySummary;
  vehicle: string;
  rideProduct: string;
  status: string;
  approvalStatus: Approval;
  approvalNote: string | null;
  approvalUpdatedAt: string;
  locationUpdatedAt: string | null;
  plate: string | null;
  vehicleMake: string | null;
  vehicleModel: string | null;
  vehicleYear: number | null;
  vehicleColour: string | null;
  user: Person;
  declarations: Declarations;
  uploads: Uploads | null;
};

/**
 * What the applicant said about themselves.
 *
 * The operator was previously deciding on a name, a phone number and a vehicle
 * string. This shows the checklist they filled in -- and says plainly what it
 * is, because a row of green ticks that reads as "verified" would be worse than
 * showing nothing at all.
 *
 * Kept deliberately separate from the uploaded documents below it. A tick here
 * is something the applicant typed; a file there is something they sent. Merging
 * the two into one progress bar would erase the only distinction that matters
 * when the decision is whether somebody may carry passengers.
 */
function Declared({ declarations, notice }: { declarations: Declarations; notice: string }) {
  const { items, missingRequired, safetyAccepted, city } = declarations;
  return (
    <div className="mt-3 rounded-xl border border-foreground/10 bg-foreground/[0.02] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-warning">Declared, not verified</p>
      <p className="mt-1 text-[11px] text-muted">{notice}</p>
      <ul className="mt-2 space-y-1">
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-2 text-xs">
            <span aria-hidden className={item.declared ? "text-foreground" : "text-muted"}>
              {item.declared ? "▣" : "▢"}
            </span>
            <span className={item.declared ? "" : "text-muted"}>
              {item.label}
              {item.required && !item.declared && <strong className="text-danger"> — required, not declared</strong>}
              <span className="sr-only">{item.declared ? ": declared by the applicant" : ": not declared"}</span>
            </span>
          </li>
        ))}
      </ul>
      {missingRequired.length > 0 && (
        <p className="mt-2 text-xs text-danger">
          {missingRequired.length} required item{missingRequired.length === 1 ? " was" : "s were"} not declared.
        </p>
      )}
      {safetyAccepted === false && <p className="mt-2 text-xs text-danger">The safety undertaking was not accepted.</p>}
      {city && <p className="mt-2 text-xs text-muted">Applied in {city}.</p>}
    </div>
  );
}

const TONE: Record<Approval, string> = {
  DRAFT: "border-foreground/15 text-muted",
  SUBMITTED: "border-amber-400/40 text-warning",
  UNDER_REVIEW: "border-amber-400/40 text-warning",
  APPROVED: "border-primary/40 text-primary",
  REJECTED: "border-danger/40 text-danger",
  SUSPENDED: "border-danger/40 text-danger",
};

function Badge({ status }: { status: Approval }) {
  return (
    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${TONE[status]}`}>
      {status.replace("_", " ").toLowerCase()}
    </span>
  );
}

export default function AdminApprovalsPage() {
  return <Suspense fallback={<p className="p-4 text-sm text-muted" role="status">Loading approvals…</p>}><ScopedApprovals /></Suspense>;
}
function ScopedApprovals() {
  const targetDriver = useSearchParams().get("driverId");
  const owner = useSession(s => s.userId);
  const role = useSession(s => s.role);
  return <OwnedApprovals key={`${owner}:${role}:${targetDriver ?? "all"}`} owner={owner} role={role} targetDriver={targetDriver} />;
}
function OwnedApprovals({ owner, role, targetDriver }: { owner: string | null; role: string; targetDriver: string | null }) {
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const current = useCallback(() => active.current && useSession.getState().userId === owner && useSession.getState().role === role, [owner, role]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  /** Sent with the queue so this screen cannot render ticks without saying what they are. */
  const [notice, setNotice] = useState("Declared by the applicant. Nothing has been verified.");
  const [pending, setPending] = useState({ merchants: 0, drivers: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  /**
   * Whether this operator can open documents at all.
   *
   * Checked once, ahead of anybody needing it. The failure it catches -- this
   * platform's operator list and the auth database's profiles.role disagreeing
   * -- otherwise appears as a queue where every document refuses to open, at the
   * moment somebody is trying to check a driving licence.
   */
  const [access, setAccess] = useState<{ ready: boolean; reason: string | null; sql: string | null } | null>(null);

  const apply = useCallback(async () => {
    if (!current()) return;
    const query = targetDriver ? `?driverId=${encodeURIComponent(targetDriver)}` : "";
    const res = await apiFetch(`/api/admin/approvals${query}`, { cache: "no-store" });
    const data = await res.json();
    if (!current()) return;
    if (!res.ok) throw new Error(data.error || "Could not load the approval queue");
    setMerchants(data.merchants ?? []);
    setDrivers(data.drivers ?? []);
    setPending(data.pending ?? { merchants: 0, drivers: 0 });
    if (typeof data.declarationNotice === "string") setNotice(data.declarationNotice);
  }, [current, targetDriver]);

  const load = useCallback(async () => {
    if (!current()) return;
    setLoading(true);
    setError(null);
    try {
      await apply();
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : "Could not load the approval queue");
    } finally {
      if (current()) setLoading(false);
    }
  }, [apply, current]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch("/api/admin/document-access", { cache: "no-store" });
        if (!res.ok) return; // Not being able to ask is not worth a banner of its own.
        const body = await res.json();
        if (!cancelled && current() && body && body.ready === false) setAccess(body);
      } catch {
        /* the queue still works; this is a warning, not a dependency */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [current]);

  // The first load runs without a synchronous setState: loading already starts
  // true, and the refresh button reuses load().
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await apply();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the approval queue");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  useEffect(() => {
    if (loading) return;
    if (!targetDriver) return;
    document.getElementById(`driver-${targetDriver}`)?.scrollIntoView({ block: "start" });
  }, [loading, drivers, targetDriver]);

  /**
   * An approval blocked on missing documents comes back as a 409 naming them.
   * Kept per applicant so a blocked approval on one card does not put a warning
   * on every other card in the queue.
   */
  const [blocked, setBlocked] = useState<Record<string, { message: string; canOverride: boolean }>>({});

  async function act(actor: "MERCHANT" | "DRIVER", id: string, action: string, override = false) {
    if (!current()) return;
    setBusy(id + action);
    setError(null);
    try {
      const res = await apiFetch("/api/admin/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, id, action, note: notes[id] || "", ...(override ? { override: true } : {}) }),
      });
      const data = await res.json();
      if (!current()) return;
      if (res.status === 409 && Array.isArray(data.missingRequired)) {
        // Not a failure to report at the top of the page: it is this applicant's
        // state, and the operator can act on it right here.
        setBlocked((b) => ({ ...b, [id]: { message: data.error, canOverride: true } }));
        return;
      }
      if (!res.ok) throw new Error(data.error || "The change was not applied");
      setBlocked((b) => {
        const next = { ...b };
        delete next[id];
        return next;
      });
      await load();
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : "The change was not applied");
    } finally {
      if (current()) setBusy(null);
    }
  }

  function Actions({ actor, id, status }: { actor: "MERCHANT" | "DRIVER"; id: string; status: Approval }) {
    const approved = status === "APPROVED";
    const stop = blocked[id];
    return (
      <div className="mt-4 space-y-2">
        {stop && (
          <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs" role="alert">
            <p className="font-semibold text-danger">Not approved</p>
            <p className="mt-1">{stop.message}</p>
            <p className="mt-1 text-muted">
              Ask the applicant to upload them, or approve anyway with a reason in the box below. The reason is
              kept on the account and starts the note, so the next person to look will see it.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              disabled={busy !== null}
              onClick={() => void act(actor, id, "approve", true)}
            >
              Approve without documents
            </Button>
          </div>
        )}
        <label className="sr-only" htmlFor={`note-${id}`}>
          Reason or note
        </label>
        <input
          id={`note-${id}`}
          value={notes[id] ?? ""}
          onChange={(e) => setNotes((n) => ({ ...n, [id]: e.target.value }))}
          placeholder="Reason — required to reject, suspend, or approve without documents"
          className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
        />
        <div className="flex flex-wrap gap-2">
          {!approved && (
            <Button size="sm" disabled={busy !== null} onClick={() => void act(actor, id, "approve")}>
              {busy === id + "approve" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Approve
            </Button>
          )}
          {status !== "UNDER_REVIEW" && !approved && (
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void act(actor, id, "review")}>
              Start review
            </Button>
          )}
          {approved ? (
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void act(actor, id, "suspend")}>
              Suspend
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void act(actor, id, "reject")}>
              Reject
            </Button>
          )}
        </div>
      </div>
    );
  }

  // Live stores whose pickup pin nobody has confirmed at the door. Generals are
  // sent to that pin, so these come first on the screen, each linking to its card.
  const unconfirmedPickups = merchants.filter(
    (m) => !m.proposalOnly && m.approvalStatus === "APPROVED" && m.pickupVerified === false,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Approvals</h1>
          <p className="mt-1 text-muted">
            {pending.merchants} merchant{pending.merchants === 1 ? "" : "s"} and {pending.drivers} General
            {pending.drivers === 1 ? "" : "s"} awaiting a decision. Nothing trades or dispatches until it is approved here.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {access && !access.ready && (
        <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm" role="alert">
          <p className="font-semibold text-warning">Documents will not open for this account</p>
          <p className="mt-1 text-muted">{access.reason}</p>
          {access.sql && (
            <pre className="mt-2 overflow-x-auto rounded-lg border border-foreground/10 bg-background/50 p-2 text-[11px]">
              {access.sql}
            </pre>
          )}
        </div>
      )}

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {!loading && (
        <section
          id="unconfirmed-pickups"
          className={`scroll-mt-20 rounded-2xl border p-4 text-sm ${unconfirmedPickups.length ? "border-warning/40 bg-warning/10" : "border-foreground/10 bg-foreground/[0.03]"}`}
          aria-label="Live stores with an unconfirmed pickup point"
        >
          <p className="font-semibold">
            {unconfirmedPickups.length === 0
              ? "Every live store's pickup point has been confirmed at the door."
              : `${unconfirmedPickups.length} live store${unconfirmedPickups.length === 1 ? " has" : "s have"} a pickup point nobody has confirmed at the door.`}
          </p>
          {unconfirmedPickups.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {unconfirmedPickups.map((m) => (
                <li key={m.id}>
                  <a href={`#store-${m.id}`} className="inline-block rounded-full border border-foreground/15 px-3 py-1 text-xs hover:border-primary/50 hover:text-primary">
                    {m.businessName}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Merchants</h2>
            {merchants.length === 0 ? (
              <div className="card-surface p-8 text-center text-muted">No merchant accounts yet.</div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {merchants.map((m) => (
                  <article key={m.id} id={`store-${m.id}`} className="scroll-mt-20 rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-6">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-lg font-semibold">{m.businessName}</h3>
                      <Badge status={m.approvalStatus} />
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {m.user.name} · {m.user.email} · {m.user.phone}
                    </p>
                    <p className="mt-2 text-sm text-muted">
                      {m.services.map(typeLabel).join(", ") || "No service types"} · {m._count.products} product
                      {m._count.products === 1 ? "" : "s"}
                    </p>
                    {m.approvalNote && <p className="mt-2 text-sm text-muted">Note: {m.approvalNote}</p>}
                    <Declared declarations={m.declarations} notice={notice} />
                    <ApplicationDocuments actor="MERCHANT" id={m.id} uploads={m.uploads} />
                    {!m.proposalOnly && m.approvalStatus === "APPROVED" && m.pickupVerified === false && (
                      <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="note">
                        <p><strong>Pickup not confirmed at the door.</strong> Generals are sent to this pin. Check it on site, then confirm it here.</p>
                        <ConfirmPickup vendorId={m.id} onDone={() => void load()} />
                      </div>
                    )}
                    {m.proposalOnly && <GoLivePanel vendorId={m.id} businessName={m.businessName} onDone={() => void load()} />}
                    <Actions actor="MERCHANT" id={m.id} status={m.approvalStatus} />
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Generals</h2>
            {drivers.length === 0 ? (
              <div className="card-surface p-8 text-center text-muted">No General accounts yet.</div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {drivers.map((d) => (
                  <article key={d.id} id={`driver-${d.id}`} className="scroll-mt-20 rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-6">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-lg font-semibold">{d.user.name}</h3>
                      <Badge status={d.approvalStatus} />
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {d.user.email} · {d.user.phone}
                    </p>
                    <p className="mt-2 text-sm text-muted">
                      {d.vehicle} · category {d.rideProduct} · {d.status.toLowerCase()}
                    </p>
                    <p className="mt-1 text-sm">
                      {d.plate ? (
                        <>Registration <strong className="font-mono tracking-wide">{d.plate}</strong></>
                      ) : (
                        // Every driver who signed up before the registration was a
                        // field reads like this. Saying so is better than parsing
                        // the display string above and guessing.
                        <span className="text-warning">No registration on record</span>
                      )}
                      {(d.vehicleMake || d.vehicleModel || d.vehicleYear || d.vehicleColour) && (
                        <span className="text-muted">
                          {" · "}
                          {[d.vehicleMake, d.vehicleModel, d.vehicleYear, d.vehicleColour].filter(Boolean).join(" ")}
                        </span>
                      )}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {d.locationUpdatedAt
                        ? `Location last reported ${new Date(d.locationUpdatedAt).toLocaleString("en-ZA")}`
                        : "No location has ever been reported"}
                    </p>
                    {d.approvalNote && <p className="mt-2 text-sm text-muted">Note: {d.approvalNote}</p>}
                    <Declared declarations={d.declarations} notice={notice} />
                    <div className="mt-3 rounded-xl border border-foreground/10 p-3 text-xs">
                      <p className="font-semibold">Document expiry: {d.documentExpiry?.state === "CURRENT" ? "current" : d.documentExpiry?.state === "EXPIRED" ? "expired" : d.documentExpiry?.state === "REJECTED" ? "review rejected" : d.documentExpiry?.state === "PENDING" ? "awaiting review" : d.documentExpiry?.state === "MISSING" ? "required documents missing" : "validity unknown"}</p>
                      <p className="mt-1 text-muted">{d.documentExpiry?.reason || "Refresh the queue to check expiry status. No current validity has been confirmed."}</p>
                      {d.documentExpiry?.nextExpiryDate && <p className="mt-1 text-muted">Next verified expiry: {d.documentExpiry.nextExpiryDate}</p>}
                    </div>
                    <ApplicationDocuments actor="DRIVER" id={d.id} uploads={d.uploads} onReviewed={() => void load()} />
                    <Actions actor="DRIVER" id={d.id} status={d.approvalStatus} />
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
