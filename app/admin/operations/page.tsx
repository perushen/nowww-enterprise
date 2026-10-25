"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { apiFetch, useSession } from "@/lib/store";
import { SystemHealthStrip, type SystemHealth } from "@/components/admin/system-health-strip";
import { ageInWords, shortId, typeLabel } from "@/components/admin/labels";
import { CancelOrder } from "@/components/admin/cancel-order";

type Driver = {
  name: string | null;
  vehicle: string;
  gpsAgeSeconds: number | null;
  gpsFresh: boolean;
  accuracyMetres: number | null;
};

type ActiveTrip = {
  id: string;
  type: string;
  status: string;
  fulfillment: string;
  amountCents: number;
  currency: string;
  customer: string | null;
  merchant: string | null;
  pickup: string | null;
  dropoff: string | null;
  pickupVerified: boolean;
  inStateSeconds: number | null;
  driver: Driver | null;
  flags: string[];
};

type MerchantWait = {
  id: string; type: string; merchant: string | null; customer: string | null;
  amountCents: number; waitingSeconds: number | null; overdue: boolean;
};

type DispatchWait = {
  id: string; type: string; customer: string | null; merchant?: string | null; amountCents: number;
  pickup: string | null; wave: number; liveOffers: number;
  waitingSeconds: number | null; exhausted: boolean;
};

type StoreWait = {
  id: string; type: string; fulfillment?: string; merchant: string | null; customer: string | null;
  amountCents: number; waitingSeconds: number | null;
};

type PaymentWait = {
  id: string; type: string; paymentStatus: string; merchant: string | null; customer: string | null;
  amountCents: number; ageSeconds: number | null;
};

type FleetDriver = {
  id: string; name: string | null; vehicle: string; plate?: string | null; category: string; status: string;
  gpsAgeSeconds: number | null; accuracyMetres?: number | null; gpsFresh: boolean;
};

type Report = {
  active: ActiveTrip[];
  awaitingMerchant: MerchantWait[];
  awaitingDispatch: DispatchWait[];
  preparing: StoreWait[];
  readyToCollect: StoreWait[];
  paymentPending: { items: PaymentWait[]; total: number; olderThanSeconds: number };
  fleet: {
    drivers: FleetDriver[];
    online: number; busy: number; freshGps: number; staleGps: number;
  };
  attention: {
    staleGpsOnActiveTrips: number; merchantsOverdue: number;
    dispatchExhausted: number; awaitingDispatch: number; activeTrips: number;
    preparing: number; readyToCollect: number; paymentPending: number; unconfirmedPickupStores: number;
  };
  documentExpiry?: {
    checkedAt: string; totalApproved: number; totalAttention: number; limit: number; truncated: boolean; reminderDays: number;
    counts: { current: number; expiring: number; expired: number; rejected: number; unknown: number };
    items: Array<{ id: string; name: string | null; status: string; expiryStatus: string; canReceiveNewJobs: boolean; nextExpiryDate: string | null; pendingReplacement: boolean; missingKinds: string[]; pendingKinds: string[]; nextAction: string; href: string }>;
  };
  health: SystemHealth;
  recentEvents: Array<{
    id: string; bookingId: string; event: string; actorType: string;
    previousState: string | null; nextState: string | null; createdAt: string;
  }>;
  config: {
    offerTtlSeconds: number; dispatchMaxSeconds: number; merchantResponseSeconds: number;
    locationFreshnessSeconds: number; locationAccuracyMetres: number;
  };
  checkedAt: string;
};

const REFRESH_MS = 10_000;

const money = (cents: number, currency = "ZAR") =>
  `${currency.toUpperCase()} ${(cents / 100).toFixed(2)}`;

function duration(seconds: number | null) {
  if (seconds == null) return "unknown";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Stat({ label, value, alarm, sub, href }: { label: string; value: number; alarm?: boolean; sub?: string; href?: string }) {
  const body = (
    <>
      <p className={`text-2xl font-semibold ${alarm && value > 0 ? "text-danger" : ""}`}>{value}</p>
      <p className="mt-1 text-xs text-muted">{label}</p>
      {sub && <p className="mt-0.5 text-[11px] text-muted">{sub}</p>}
    </>
  );
  const cls = `block rounded-2xl border p-4 ${alarm && value > 0 ? "border-danger/40 bg-danger/[0.06]" : "border-foreground/10 bg-foreground/[0.03]"}`;
  return href ? <Link href={href} className={`${cls} hover:border-primary/40`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Who and where, in the words an operator would use on the phone. */
function who(row: { id: string; merchant?: string | null; customer?: string | null }) {
  return [`#${shortId(row.id)}`, row.merchant, row.customer].filter(Boolean).join(" · ");
}

function RowList<T extends { id: string }>({
  title, empty, rows, render, alarm,
}: {
  title: string; empty: string; rows: T[]; render: (row: T) => React.ReactNode; alarm?: (row: T) => boolean;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <div className="card-surface p-6 text-center text-muted">{empty}</div>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.id}
              className={`rounded-xl border p-4 text-sm ${alarm?.(row) ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
            >
              {render(row)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const paymentWords: Record<string, string> = {
  UNPAID: "Checkout not started or abandoned",
  PENDING: "Checkout started, not confirmed",
  FAILED: "Payment failed",
};

export default function AdminOperationsPage() {
  const owner = useSession(s => s.userId);
  const role = useSession(s => s.role);
  if (!owner) return <p className="text-sm text-danger" role="alert">Sign in with your administrator account to view live operations.</p>;
  return <OwnedOperations key={`${owner}:${role}`} owner={owner} role={role} />;
}

function OwnedOperations({ owner, role }: { owner: string; role: string }) {
  const active = useRef(true);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; request.current?.abort(); };
  }, []);
  // The server also authorizes allowlisted operators with legacy USER profiles.
  // A local role identifies the scope to retire; it never grants API access.
  const current = useCallback(() => active.current && useSession.getState().userId === owner && useSession.getState().role === role, [owner, role]);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = useCallback(async (replace = false) => {
    if (!current()) return;
    if (request.current) {
      if (!replace) return;
      request.current.abort();
    }
    const controller = new AbortController();
    request.current = controller;
    try {
      const res = await apiFetch("/api/admin/operations", { cache: "no-store", signal: controller.signal });
      if (!current() || controller.signal.aborted || request.current !== controller) return;
      if (res.status === 401 || res.status === 403) {
        setReport(null);
        throw new Error("Your administrator access could not be verified. Sign in again to view live operations.");
      }
      const data = await res.json();
      if (!current() || controller.signal.aborted || request.current !== controller) return;
      if (!res.ok) throw new Error(data.error || "Could not load live operations");
      setReport(data);
      setError(null);
    } catch (e) {
      if (!current() || controller.signal.aborted) return;
      throw e;
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [current]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await fetchReport(true);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : "Could not load live operations");
    } finally {
      if (current()) setLoading(false);
    }
  }, [fetchReport, current]);

  // First load without a synchronous setState; loading already starts true.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchReport();
      } catch (e) {
        if (!cancelled && current()) setError(e instanceof Error ? e.message : "Could not load live operations");
      } finally {
        if (!cancelled && current()) setLoading(false);
      }
    })();
    // A supervised pilot is watched, not polled by hand.
    const timer = setInterval(() => {
      void fetchReport().catch(e => { if (current()) setError(e instanceof Error ? e.message : "Could not update live operations"); });
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      request.current?.abort();
    };
  }, [fetchReport, current]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Live operations</h1>
          <p className="mt-1 text-muted">
            Refreshes every {REFRESH_MS / 1000} seconds. Everything here is recorded state — nothing is
            estimated, and an unknown is shown as unknown.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      <Link className="text-link text-sm" href="/admin/transport-recovery">Review interrupted ride and parcel confirmations</Link>

      {error && <div className="text-sm text-danger" role="alert"><p>{error}</p>{report && <p className="mt-1 text-xs text-muted">Showing the last received information. Refresh to retry; the details below may be out of date.</p>}</div>}

      {loading && !report ? (
        <div role="status" className="flex items-center justify-center gap-3 py-12 text-sm text-muted">
          <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-primary" />
          <span>Loading live operations…</span>
        </div>
      ) : report ? (
        <>
          {report.health && <SystemHealthStrip health={report.health} checkedAt={report.checkedAt} />}

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Active trips" value={report.attention.activeTrips} />
            <Stat label="Awaiting dispatch" value={report.attention.awaitingDispatch} />
            <Stat
              label="Generals online"
              value={report.fleet.online + report.fleet.busy}
              sub={`${report.fleet.freshGps} with fresh GPS · ${report.fleet.busy} on a job`}
              href="#fleet"
            />
            <Stat label="Paid, store preparing" value={report.attention.preparing} href="#preparing" />
            <Stat label="Ready to collect" value={report.attention.readyToCollect} href="#ready-to-collect" />
            <Stat label="Stale GPS on a trip" value={report.attention.staleGpsOnActiveTrips} alarm />
            <Stat label="Merchants overdue" value={report.attention.merchantsOverdue} alarm />
            <Stat label="Dispatch giving up" value={report.attention.dispatchExhausted} alarm />
            <Stat label="Payment pending > 15 min" value={report.attention.paymentPending} href="#payment-pending" />
            <Stat
              label="Live stores, pickup unconfirmed"
              value={report.attention.unconfirmedPickupStores}
              alarm
              href="/admin/approvals#unconfirmed-pickups"
            />
          </section>

          {report.fleet.staleGps > 0 && (
            <p className="rounded-xl border border-amber-400/40 bg-amber-400/[0.06] p-4 text-sm text-warning">
              {report.fleet.staleGps} General{report.fleet.staleGps === 1 ? " is" : "s are"} online with stale
              GPS. Dispatch cannot offer them anything, and they probably do not know.
            </p>
          )}

          {report.documentExpiry && (
            <section id="document-expiry" className="scroll-mt-20 space-y-3">
              <h2 className="text-lg font-semibold">General document expiry</h2>
              <p className="text-sm text-muted">
                All {report.documentExpiry.totalApproved} approved Generals, including those offline. Checked {new Date(report.documentExpiry.checkedAt).toLocaleString("en-ZA")}.
                {" "}Upcoming means within {report.documentExpiry.reminderDays} days. Dates are valid through the printed date in South Africa.
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <Stat label="Current" value={report.documentExpiry.counts.current} />
                <Stat label="Expiring soon" value={report.documentExpiry.counts.expiring} />
                <Stat label="Expired" value={report.documentExpiry.counts.expired} alarm />
                <Stat label="Rejected" value={report.documentExpiry.counts.rejected} alarm />
                <Stat label="Unknown / needs review" value={report.documentExpiry.counts.unknown} />
              </div>
              {report.documentExpiry.items.length === 0 ? (
                <p className="card-surface p-6 text-center text-muted">No approved General has a document-expiry action pending.</p>
              ) : (
                <ul className="space-y-2">
                  {report.documentExpiry.items.map(driver => (
                    <li key={driver.id} className={`rounded-xl border p-4 text-sm ${!driver.canReceiveNewJobs ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}>
                      <p className="font-medium">{driver.name || "General"} · {driver.status.toLowerCase()} · {driver.expiryStatus === "unknown" ? "Expiry not verified" : driver.expiryStatus === "expiring" ? "Expiring soon" : driver.expiryStatus}</p>
                      <p className="mt-1 text-muted">{driver.nextAction}</p>
                      {driver.nextExpiryDate && <p className="mt-1 text-muted">Next required expiry: {driver.nextExpiryDate}</p>}
                      {driver.missingKinds.length > 0 && <p className="mt-1 text-muted">Missing: {driver.missingKinds.join(", ")}</p>}
                      {driver.pendingKinds.length > 0 && <p className="mt-1 text-muted">Awaiting expiry review: {driver.pendingKinds.join(", ")}</p>}
                      {driver.pendingReplacement && <p className="mt-1 text-warning">A replacement upload is awaiting review; the recorded decision still applies.</p>}
                      <p className={`mt-1 ${driver.canReceiveNewJobs ? "text-muted" : "text-danger"}`}>{driver.canReceiveNewJobs ? "Document expiry does not currently block new jobs. Other eligibility checks still apply." : "New jobs blocked by document expiry requirements. Current trips retain their lifecycle controls."}</p>
                      <Link className="mt-2 inline-block font-medium text-primary underline underline-offset-4" href={driver.href}>Review documents</Link>
                    </li>
                  ))}
                </ul>
              )}
              {report.documentExpiry.truncated && <p className="text-xs text-muted">Showing the first {report.documentExpiry.items.length} of {report.documentExpiry.totalAttention} requiring attention, ordered by General ID. Totals cover the entire approved cohort. Review all applications from <Link href="/admin/approvals" className="underline">Approvals</Link>.</p>}
            </section>
          )}

          <section id="fleet" className="scroll-mt-20 space-y-3">
            <h2 className="text-lg font-semibold">Generals on shift</h2>
            {report.fleet.drivers.length === 0 ? (
              <div className="card-surface p-6 text-center text-muted">No approved General is online.</div>
            ) : (
              <>
              {/* Phone: one line per General, freshness first, nothing off-screen. */}
              <ul className="space-y-2 md:hidden">
                {report.fleet.drivers.map((d) => (
                  <li key={d.id} className={`rounded-xl border p-3 text-sm ${d.gpsFresh ? "border-foreground/10 bg-foreground/[0.03]" : "border-danger/40 bg-danger/[0.05]"}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-medium">{d.name || "General"}</p>
                      <span className={d.gpsFresh ? "text-primary" : "text-danger"}>{d.gpsFresh ? "Fresh" : "Stale"}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {d.status === "BUSY" ? "On a job" : "Online"} · GPS{" "}
                      {d.gpsAgeSeconds == null ? "never reported" : `${ageInWords(d.gpsAgeSeconds)} ago`}
                      {d.accuracyMetres != null ? `, ±${Math.round(d.accuracyMetres)} m` : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {d.vehicle}
                      {d.plate && !d.vehicle.replace(/\s|-/g, "").includes(d.plate) ? ` · ${d.plate}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto rounded-2xl border border-foreground/10 bg-foreground/[0.03] md:block">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wider text-muted">
                    <tr className="border-b border-foreground/10">
                      <th className="px-4 py-2.5 font-medium">General</th>
                      <th className="px-4 py-2.5 font-medium">Vehicle</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 font-medium">Last GPS</th>
                      <th className="px-4 py-2.5 font-medium">Dispatch sees them</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.fleet.drivers.map((d) => (
                      <tr key={d.id} className="border-b border-foreground/5 last:border-0">
                        <td className="px-4 py-2.5 font-medium">{d.name || "General"}</td>
                        <td className="px-4 py-2.5 text-muted">
                          {d.vehicle}
                          {d.plate && !d.vehicle.replace(/\s|-/g, "").includes(d.plate) ? ` · ${d.plate}` : ""}
                        </td>
                        <td className="px-4 py-2.5">{d.status === "BUSY" ? "On a job" : "Online"}</td>
                        <td className="px-4 py-2.5 text-muted">
                          {d.gpsAgeSeconds == null ? "Never reported" : `${ageInWords(d.gpsAgeSeconds)} ago`}
                          {d.accuracyMetres != null ? `, ±${Math.round(d.accuracyMetres)} m` : ""}
                        </td>
                        <td className="px-4 py-2.5">
                          {d.gpsFresh ? (
                            <span className="text-primary">Fresh</span>
                          ) : (
                            <span className="text-danger">Stale — not offered jobs</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
            <p className="text-xs text-muted">
              Fresh means a fix within {report.config.locationFreshnessSeconds}s and ±{report.config.locationAccuracyMetres} m — the
              same rule dispatch uses to decide who can be offered a job.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Active trips</h2>
            {report.active.length === 0 ? (
              <div className="card-surface p-8 text-center text-muted">Nothing is in progress.</div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {report.active.map((trip) => (
                  <article
                    key={trip.id}
                    className={`rounded-2xl border p-5 ${trip.flags.length ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">
                        {typeLabel(trip.type)}
                        {trip.fulfillment === "collection" ? " (collection)" : ""} ·{" "}
                        {trip.status.toLowerCase().replace("_", " ")}
                      </h3>
                      <span className="text-sm text-muted">{money(trip.amountCents, trip.currency)}</span>
                    </div>
                    <p className="mt-1 text-sm">{who(trip)}</p>
                    <p className="mt-1 text-sm text-muted">in this state for {duration(trip.inStateSeconds)}</p>
                    <p className="mt-1 text-sm text-muted">
                      {trip.pickup || "—"} → {trip.dropoff || "—"}
                    </p>
                    {trip.driver ? (
                      <p className="mt-2 text-sm">
                        {trip.driver.name || "General"} · {trip.driver.vehicle} ·{" "}
                        {trip.driver.gpsFresh ? (
                          <span className="text-primary">
                            GPS {duration(trip.driver.gpsAgeSeconds)} old
                            {trip.driver.accuracyMetres != null ? `, ±${Math.round(trip.driver.accuracyMetres)}m` : ""}
                          </span>
                        ) : (
                          <span className="text-danger">
                            GPS stale — last fix {duration(trip.driver.gpsAgeSeconds)} ago
                          </span>
                        )}
                      </p>
                    ) : trip.fulfillment === "collection" ? (
                      <p className="mt-2 text-sm text-muted">Collection order — the customer collects, no General.</p>
                    ) : (
                      <p className="mt-2 text-sm text-danger">No General assigned.</p>
                    )}
                    {trip.fulfillment === "delivery" && !trip.pickupVerified && trip.status !== "ASSIGNED" && (
                      <p className="mt-1 text-sm text-warning">Pickup was never verified.</p>
                    )}
                    <CancelOrder bookingId={trip.id} paid onDone={() => void load()} />
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Waiting on a merchant</h2>
            {report.awaitingMerchant.length === 0 ? (
              <div className="card-surface p-6 text-center text-muted">No paid order is waiting.</div>
            ) : (
              <ul className="space-y-2">
                {report.awaitingMerchant.map((row) => (
                  <li
                    key={row.id}
                    className={`rounded-xl border p-4 text-sm ${row.overdue ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
                  >
                    <p className="font-medium">{typeLabel(row.type)} · {who(row)}</p>
                    <p className="mt-1 text-muted">
                      {money(row.amountCents)} · waiting{" "}
                      {duration(row.waitingSeconds)}
                      {row.overdue ? " — past the response window" : ""}
                    </p>
                    <CancelOrder bookingId={row.id} paid onDone={() => void load()} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Waiting for a General</h2>
            {report.awaitingDispatch.length === 0 ? (
              <div className="card-surface p-6 text-center text-muted">Nothing is waiting for dispatch.</div>
            ) : (
              <ul className="space-y-2">
                {report.awaitingDispatch.map((row) => (
                  <li
                    key={row.id}
                    className={`rounded-xl border p-4 text-sm ${row.exhausted ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
                  >
                    <p className="font-medium">{typeLabel(row.type)} · {who(row)}</p>
                    <p className="mt-1 text-muted">
                      {row.pickup || "Pickup"} · {money(row.amountCents)} · wave {row.wave} ·{" "}
                      {row.liveOffers} live offer{row.liveOffers === 1 ? "" : "s"} · waiting{" "}
                      {duration(row.waitingSeconds)}
                    </p>
                    {row.exhausted && (
                      <p className="mt-1 text-danger">
                        Out of dispatch budget — the next sweep will cancel this and refund the customer.
                      </p>
                    )}
                    <CancelOrder bookingId={row.id} paid onDone={() => void load()} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div id="preparing" className="scroll-mt-20">
            <RowList
              title="Paid, store preparing"
              empty="No store is preparing a paid order."
              rows={report.preparing}
              render={(row) => (
                <>
                  <p className="font-medium">
                    {typeLabel(row.type)}
                    {row.fulfillment === "collection" ? " (collection)" : ""} · {who(row)}
                  </p>
                  <p className="mt-1 text-muted">
                    {money(row.amountCents)} · preparing for {ageInWords(row.waitingSeconds)}
                  </p>
                  <CancelOrder bookingId={row.id} paid onDone={() => void load()} />
                </>
              )}
            />
          </div>

          <div id="ready-to-collect" className="scroll-mt-20">
            <RowList
              title="Paid collection orders ready to collect"
              empty="No collection order is waiting for its customer."
              rows={report.readyToCollect}
              render={(row) => (
                <>
                  <p className="font-medium">{typeLabel(row.type)} · {who(row)}</p>
                  <p className="mt-1 text-muted">
                    {money(row.amountCents)} · ready for {ageInWords(row.waitingSeconds)}
                  </p>
                  <CancelOrder bookingId={row.id} paid onDone={() => void load()} />
                </>
              )}
            />
          </div>

          <div id="payment-pending" className="scroll-mt-20">
            <RowList
              title={`Payment pending for more than ${Math.round(report.paymentPending.olderThanSeconds / 60)} minutes`}
              empty="No open order is stuck before payment."
              rows={report.paymentPending.items}
              render={(row) => (
                <>
                  <p className="font-medium">{typeLabel(row.type)} · {who(row)}</p>
                  <p className="mt-1 text-muted">
                    {paymentWords[row.paymentStatus] ?? row.paymentStatus} · {money(row.amountCents)} · placed{" "}
                    {ageInWords(row.ageSeconds)} ago
                  </p>
                </>
              )}
            />
            {report.paymentPending.total > report.paymentPending.items.length && (
              <p className="mt-2 text-xs text-muted">
                Showing the {report.paymentPending.items.length} most recent of {report.paymentPending.total}.
              </p>
            )}
          </div>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Recent activity</h2>
            {report.recentEvents.length === 0 ? (
              <div className="card-surface p-6 text-center text-muted">No lifecycle events recorded yet.</div>
            ) : (
              <ol className="space-y-1 text-sm">
                {report.recentEvents.map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-2 border-b border-foreground/5 py-1.5">
                    <span className="text-muted">{new Date(e.createdAt).toLocaleTimeString("en-ZA")}</span>
                    <span className="font-medium">{e.event.toLowerCase().replace(/_/g, " ")}</span>
                    <span className="text-muted">{e.actorType.toLowerCase()}</span>
                    <span className="font-mono text-xs text-muted">#{shortId(e.bookingId)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <p className="text-xs text-muted">
            Checked {new Date(report.checkedAt).toLocaleString("en-ZA")}. Offers lapse after{" "}
            {report.config.offerTtlSeconds}s; dispatch gives up after {report.config.dispatchMaxSeconds}s;
            merchants are chased after {report.config.merchantResponseSeconds}s.
          </p>
        </>
      ) : null}
    </div>
  );
}
