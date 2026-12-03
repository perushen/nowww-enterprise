"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MapPin,
  Navigation,
  CheckCircle2,
  Play,
  Wallet,
  Loader2,
  MapPinned,
  Bell,
} from "lucide-react";
import { PortalShell } from "@/components/portals/portal-shell";
import { Button, buttonClassName } from "@/components/ui/button";
import { statusLabel } from "@/components/ui/status-badge";
import { typeLabel } from "@/components/admin/labels";
import { SAFETY_NOTICE } from "@/lib/safety-notice";
import { Money } from "@/components/ui/money";
import { useSession, apiFetch } from "@/lib/store";
import { ArrivalAlerts, useArrivalChime } from "@/components/portal/arrival-alerts";
import { asPlace } from "@/lib/utils";
import type { DriverDocumentExpirySummary } from "@/lib/document-expiry-contract";
import { DashboardSync, useDashboardSync } from "@/components/portal/dashboard-sync";

/** A General's own status, in words: "ONLINE" on screen reads as a debug value. */
const DRIVER_STATUS_LABEL: Record<string, string> = { ONLINE: "Online", OFFLINE: "Offline", BUSY: "On a job" };

const nav = [
  { href: "/driver", label: "Dashboard" },
  { href: "/driver/documents", label: "Documents" },
  { href: "/join", label: "All portals" },
];

type Job = {
  pickupVerified?: boolean;
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  pickup?: unknown;
  dropoff?: unknown;
  otpVerified?: boolean;
  user?: { name: string; phone: string };
  /** What this General earns, by the ledger's own split (lib/ledger.ts). */
  earnCents?: number;
  /** This General's live offer on the job, if they hold one. */
  offer?: { expiresAt: string; wave: number } | null;
  /** False while the job is offered to someone else. */
  claimable?: boolean;
  claimReason?: "offered"|"reserved"|"open"|"awaiting_offer";
  pickupKm?:number;
  /** Open jobs: the store's name, the drop-off area only, and the distance. */
  store?: string | null;
  dropoffArea?: string;
  tripKm?: number | null;
  vehicleIdentity?: { vehicle?: string | null; vehicleMake?: string | null; vehicleModel?: string | null; vehicleColour?: string | null; plate?: string | null } | null;
  handover?: { pickup: { valid: boolean; expiresAt: string | null }; delivery: { valid: boolean; expiresAt: string | null } };

};

type Earnings = {
  today: { trips: number; gross: number; net: number };
  week: { trips: number; gross: number; net: number };
  allTime: { trips: number; gross: number; net: number };
  keepRate: number;
  checkedAt?: string;
  cohort?: string;
};

type Payouts = {
  checkedAt?: string;
  balance: { owedCents: number; unsettledCents: number; inFlightCents: number; readyCents: number; paidCents: number; currency: string };
  recent: Array<{ amountCents: number; currency: string; status: string; paidAt: string; reference: string }>;
};

class GeneralAccessDenied extends Error {}
async function driverData<T>(path: string, signal: AbortSignal, fallback: string): Promise<T> {
  const response = await apiFetch(path, { signal }); const data = await response.json();
  if (response.status === 401 || response.status === 403) throw new GeneralAccessDenied("Sign in again with your General account.");
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : fallback);
  return data as T;
}

type Notif = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
};

export default function DriverPortalPage() {
  const userId = useSession(s => s.userId);
  const role = useSession(s => s.role);
  const hydrated = useSyncExternalStore(
    useCallback(notify => useSession.persist.onFinishHydration(notify), []),
    () => useSession.persist.hasHydrated(),
    () => false,
  );
  if (!hydrated) return <div role="status" className="p-8 text-center text-muted">Loading your account…</div>;
  return <DriverDashboard key={`${userId}:${role}`} />;
}

function DriverDashboard() {
  const session = useSession();
  const router = useRouter();
  const actionRequest = useRef<AbortController | null>(null);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; actionRequest.current?.abort(); }; }, []);
  const owner = session.userId;
  const ownerRole = session.role;
  // Geolocation can finish after navigation or sign-in changes this account.
  // apiFetch reads the current session, so an old action must stop first.
  const scopeCurrent = useCallback(() => {
    const current = useSession.getState();
    return active.current && current.userId === owner && current.role === ownerRole;
  }, [owner, ownerRole]);
  const [driver, setDriver] = useState<{
    id: string;
    vehicle: string;
    status: string;
    approvalStatus?: string;
    approvalNote?: string | null;
    bookings?: Job[];
  } | null>(null);
  const [documentExpiry, setDocumentExpiry] = useState<DriverDocumentExpirySummary | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsLoaded, setJobsLoaded] = useState(false);
  const [payouts, setPayouts] = useState<Payouts | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [incidentJob, setIncidentJob] = useState<string | null>(null);
  const [incidentDetail, setIncidentDetail] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [alerts, setAlerts] = useState<Notif[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});

  const gpsLastSent=useRef(0);
  const [dispatch, setDispatch] = useState<{ visible: boolean; reason: string; message: string } | null>(null);
  const [gpsStatus,setGpsStatus]=useState("Location sharing is off.");
  const signedIn = Boolean(session.userId && session.role === "DRIVER");

  const loadDashboard = useCallback(async (signal: AbortSignal) => {
      const [me, j, e, n, p] = await Promise.allSettled([
        driverData<{ driver: typeof driver; dispatch?: typeof dispatch; documentExpiry?: DriverDocumentExpirySummary }>("/api/drivers/me", signal, "Your availability could not be updated."),
        driverData<{ jobs?: Job[] }>("/api/drivers/jobs", signal, "Nearby requests could not be updated."),
        driverData<{ earnings: Earnings }>("/api/drivers/earnings", signal, "Earnings could not be updated."),
        driverData<{ notifications?: Notif[] }>("/api/notifications?take=8", signal, "Job alerts could not be updated."),
        driverData<Payouts>("/api/drivers/payouts", signal, "Your payout balance could not be updated."),
      ]);
      if (signal.aborted) return null;
      if ([me, j, e, n, p].some(result => result.status === "rejected" && result.reason instanceof GeneralAccessDenied)) {
        setDriver(null); setDocumentExpiry(null); setJobs([]); setEarnings(null); setPayouts(null); setAlerts([]); setDispatch(null);
        setOtpInputs({}); setIncidentJob(null); setIncidentDetail(""); setNotice(null);
        return "Sign in again with your General account. Previous job and payout details have been cleared.";
      }
      if (me.status === "fulfilled") { setDriver(me.value.driver); setDocumentExpiry(me.value.documentExpiry ?? null); setDispatch(me.value.dispatch ?? null); }
      else setDocumentExpiry(null);
      if (j.status === "fulfilled") { setJobs(j.value.jobs || []); setJobsLoaded(true); }
      if (e.status === "fulfilled") setEarnings(e.value.earnings);
      if (p.status === "fulfilled") { setPayouts(p.value); setPayoutError(null); }
      else setPayoutError("Payout balances could not be refreshed. Contact support or retry updates.");
      if (n.status === "fulfilled") {
        const nData = n.value;
        const list: Notif[] = (nData.notifications || []).filter(
          (x: Notif) =>
            x.type === "JOB_REQUEST" ||
            x.type === "JOB_PAID" ||
            !x.read,
        );
        setAlerts(list.slice(0, 6));
      }
      const failed = [me, j, e, n].filter(r => r.status === "rejected");
      return failed.length ? failed.map(r => r.reason instanceof Error ? r.reason.message : "Dashboard updates unavailable.").join(" ") : null;
  }, []);
  const { refresh, syncError, lastUpdated } = useDashboardSync(signedIn, loadDashboard);

  useEffect(() => {
    if (!signedIn) router.replace("/onboard/driver");
  }, [signedIn, router]);

  const driverStatus=driver?.status;
  useEffect(()=>{
    if(!signedIn || !driverStatus || !["ONLINE","BUSY"].includes(driverStatus))return;
    if(!navigator.geolocation)return;
    const send=(position:GeolocationPosition)=>{
      if(!scopeCurrent())return;
      if(Date.now()-gpsLastSent.current<5000)return;
      gpsLastSent.current=Date.now();
      void apiFetch("/api/drivers/me",{method:"PATCH",body:JSON.stringify({currentLat:position.coords.latitude,currentLng:position.coords.longitude,accuracy:position.coords.accuracy})}).then(res=>{if(scopeCurrent())setGpsStatus(res.ok?"Sharing your current GPS location.":"GPS update rejected. Check location accuracy.");}).catch(()=>{if(scopeCurrent())setGpsStatus("Location update failed. Check connectivity.");});
    };
    const watch=()=>navigator.geolocation.watchPosition(send,()=>setGpsStatus("GPS unavailable. Allow location access and keep this page open."),{enableHighAccuracy:true,maximumAge:0,timeout:15000});
    let watcher=watch();
    // watchPosition fires when the position changes, so a General waiting at a
    // rank sent nothing and fell out of dispatch after its freshness window
    // while the page still said "Online". Restarting the watch makes it deliver
    // a fresh fix at once; asking for one alongside the watch instead timed out
    // in Chromium. Every 20s, the rate the app reports at.
    const heartbeat=setInterval(()=>{
      if(Date.now()-gpsLastSent.current<15000)return;
      navigator.geolocation.clearWatch(watcher);
      watcher=watch();
    },20000);
    // A phone that slept stopped sending; coming back, send at once rather
    // than waiting for the heartbeat.
    const onVisible=()=>{
      if(document.visibilityState!=="visible")return;
      navigator.geolocation.clearWatch(watcher);
      watcher=watch();
    };
    document.addEventListener("visibilitychange",onVisible);
    return ()=>{navigator.geolocation.clearWatch(watcher);clearInterval(heartbeat);document.removeEventListener("visibilitychange",onVisible);};
  },[signedIn,driverStatus,scopeCurrent]);

  /**
   * Keep the screen on while online.
   *
   * Dispatch only sees a General whose location is under 90 seconds old, and a
   * phone browser stops the page when the screen locks. A General who went
   * online and pocketed the phone fell out of dispatch within two minutes, and
   * then checkout refused customers with "No nearby General". The lock is
   * released when the page is hidden, so it is asked for again on return.
   */
  const [screenNote,setScreenNote]=useState<string|null>(null);
  useEffect(()=>{
    if(!signedIn || !driverStatus || !["ONLINE","BUSY"].includes(driverStatus))return;
    let lock:{release:()=>Promise<void>}|null=null;
    let active=true;
    const request=async()=>{
      if(document.visibilityState!=="visible")return;
      const wake=(navigator as Navigator & {wakeLock?:{request:(type:"screen")=>Promise<{release:()=>Promise<void>}>}}).wakeLock;
      if(!wake){setScreenNote("Keep this page open with the screen on while you are online: a locked phone stops receiving jobs.");return;}
      try{const next=await wake.request("screen");if(active){lock=next;setScreenNote("Your screen stays on while you are online, so jobs keep reaching you. Keep the phone charging.");}else void next.release();}
      catch{setScreenNote("Keep this page open with the screen on while you are online: a locked phone stops receiving jobs.");}
    };
    const onVisible=()=>{if(document.visibilityState==="visible")void request();};
    void request();
    document.addEventListener("visibilitychange",onVisible);
    return ()=>{active=false;document.removeEventListener("visibilitychange",onVisible);void lock?.release().catch(()=>{});setScreenNote(null);};
  },[signedIn,driverStatus]);

  // A new job chimes, so a General does not have to watch the list.
  useArrivalChime(jobs.filter(j=>j.claimable!==false).map(j=>j.id), jobsLoaded);

  // The offer countdown ticks only while an offer is on screen.
  const [now,setNow]=useState(()=>Date.now());
  const anyOffer=jobs.some(j=>j.offer) || Boolean(driver?.bookings?.some(j=>j.handover));
  useEffect(()=>{
    if(!anyOffer)return;
    const t=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(t);
  },[anyOffer]);
  function beginAction() {
    if (!scopeCurrent() || actionRequest.current) return null;
    const controller = new AbortController(); actionRequest.current = controller;
    setBusy(true); setError(null); setNotice(null);
    const deadline = setTimeout(() => {
      if (actionRequest.current !== controller) return;
      controller.abort(); actionRequest.current = null;
      if (scopeCurrent()) { setBusy(false); setError("The response took too long. Refresh the job before trying again."); }
    }, 15000);
    return { signal: controller.signal, current: () => actionRequest.current === controller && !controller.signal.aborted && scopeCurrent(),
      finish: () => { clearTimeout(deadline); if (actionRequest.current === controller) { actionRequest.current = null; if (scopeCurrent()) setBusy(false); } } };
  }

  async function helpWithJob(job: Job, kind: "chat" | "incident") {
    const work = beginAction(); if (!work) return;
    try {
      const res = await apiFetch(kind === "chat" ? "/api/chat" : "/api/support", {
        method: "POST", signal: work.signal, body: JSON.stringify(kind === "chat"
          ? { bookingId: job.id, kind: "CUSTOMER_DRIVER" }
          : { bookingId: job.id, category: "SAFETY", subject: "Incident on current job", body: incidentDetail.trim() }),
      });
      const data = await res.json(); if (!work.current()) return;
      if (!res.ok) throw new Error(data.error || "This action is unavailable. Contact support.");
      if (kind === "chat") router.push(`/chat/${data.conversation.id}`);
      else { setIncidentJob(null); setIncidentDetail(""); setNotice(`Incident reported as ${data.case.reference}. ${SAFETY_NOTICE}`); }
    } catch (e) { if (work.current()) setError(e instanceof Error ? e.message : "This action could not be completed."); }
    finally { work.finish(); }
  }

  async function setStatus(status: "ONLINE" | "OFFLINE") {
    if (status === "ONLINE" && documentExpiry?.canReceiveNewJobs !== true) {
      setError(documentExpiry?.reason || "Document validity could not be confirmed. Refresh your dashboard or contact support."); return;
    }
    const work = beginAction(); if (!work) return;
    try {
      let location = {};
      if (status === "ONLINE") {
        if (!navigator.geolocation) throw new Error("Location is unavailable on this device.");
        const position = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }));
        location = { currentLat: position.coords.latitude, currentLng: position.coords.longitude, accuracy: position.coords.accuracy };
      }
      if (!work.current()) return;
      const response = await apiFetch("/api/drivers/me", { method: "PATCH", body: JSON.stringify({ status, ...location }), signal: work.signal });
      // The server's refusals are written for the General ("awaiting NOWWW
      // approval", "finish your current job first"); "please try again" in
      // their place only invited pressing it again.
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (work.current() && data?.documentExpiry) setDocumentExpiry(data.documentExpiry);
        throw new Error(typeof data?.error === "string" && data.error ? data.error : "Your availability could not be updated. Please try again.");
      }
      if (work.current()) await refresh();
    } catch (err) { if (work.current()) setError(err instanceof Error ? err.message : "Allow location access to go online."); } finally { work.finish(); }
  }

  async function jobAction(
    bookingId: string,
    action: "accept" | "decline" | "start" | "arrive" | "complete" | "cancel",
    otp?: string,
  ) {
    const work = beginAction(); if (!work) return;
    try {
      // Not before accept: the offer clock is running, and the feed already
      // required a fresh fix to show the job at all.
      if (action === "start" || action === "arrive" || action === "complete") await sendFreshFix(gpsLastSent, scopeCurrent);
      if (!work.current()) return;
      const res = await apiFetch("/api/drivers/jobs", {
        method: "POST", signal: work.signal,
        body: JSON.stringify({
          bookingId,
          action,
          ...(otp || otpInputs[bookingId] ? { otp:otp || otpInputs[bookingId] } : {}),
        }),
      });
      const data = await res.json();
      if (!work.current()) return;
      if (!res.ok) throw new Error(data.error || "Action failed");
      if (action === "complete" || action === "start") {
        setOtpInputs((s) => {
          const next = { ...s };
          delete next[bookingId];
          return next;
        });
      }
      await refresh();
    } catch (e) {
      if (work.current()) setError(e instanceof Error ? e.message : "Failed");
    } finally { work.finish(); }
  }

  if (!signedIn) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">
        Opening General onboarding…
      </div>
    );
  }

  const online = driver?.status === "ONLINE";
  const notApproved = !driver || driver.approvalStatus !== "APPROVED";
  const busyStatus = driver?.status === "BUSY";
  const expiry = documentExpiry;
  const documentsBlocked = expiry?.canReceiveNewJobs !== true;

  return (
    <PortalShell title="General" accent="#60a5fa" nav={nav}>
      <div className="space-y-8">
        <DashboardSync error={syncError} lastUpdated={lastUpdated} onRetry={refresh} />
        {(online || busyStatus) && (
          <>
            <ArrivalAlerts what="new jobs" />
            {screenNote && <p className="text-sm text-muted" role="status">{screenNote}</p>}
          </>
        )}
        {driver && driver.approvalStatus !== "APPROVED" && (
          <p id="approval-status" className="card-surface p-4 text-sm" role="status">
            {driver.approvalStatus === "SUSPENDED"
              ? "Your account is suspended. You cannot go online or accept jobs. Contact NOWWW support."
              : driver.approvalStatus === "REJECTED"
                ? "Your application was not approved. Contact NOWWW support."
                : "Application submitted — awaiting NOWWW approval. You cannot go online or receive jobs yet."}
            {driver.approvalNote ? " Operator note: " + driver.approvalNote : ""}
          </p>
        )}
        {driver && (
          <div id="document-expiry-status" className="card-surface p-4 text-sm" role="status">
            <p className="font-medium">Documents: {expiry?.state === "CURRENT" ? "current" : expiry?.state === "EXPIRED" ? "expired" : expiry?.state === "REJECTED" ? "review rejected" : expiry?.state === "PENDING" ? "awaiting review" : expiry?.state === "MISSING" ? "required documents missing" : "validity unknown"}</p>
            <p className="mt-1 text-muted">{expiry?.reason || "Document validity could not be confirmed. Refresh your dashboard or contact support before receiving new jobs."}</p>
            {expiry?.nextExpiryDate && <p className="mt-1 text-muted">Next verified expiry: {expiry.nextExpiryDate}. Valid through this date in South Africa.</p>}
            <Link href="/driver/documents" className="mt-2 inline-block text-primary underline">Review or replace your documents</Link>
          </div>
        )}
        <p className="text-sm text-muted" role="status">{gpsStatus} Keep this page open during your trip; background browser tracking is not guaranteed.</p>
        {/* Dispatch's own answer, so "Online" can never quietly mean invisible. */}
        {dispatch && (online || dispatch.reason === "on_job") && (
          <p
            className={dispatch.visible || dispatch.reason === "on_job"
              ? "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm"
              : "rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-medium"}
            role="status"
            data-dispatch-reason={dispatch.reason}
          >
            {dispatch.message}
          </p>
        )}
        {/* Status bar - General home */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-50" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-400" />
              </span>
              <span className="text-[11px] font-medium text-primary">
                Rides and deliveries
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight">General</h1>
            <p className="mt-1 text-sm text-muted">
              {driver?.vehicle || "Vehicle"} ·{" "}
              <span className="font-medium text-primary">
                {driver?.status ? (DRIVER_STATUS_LABEL[driver.status] ?? driver.status) : "…"}
              </span>
            </p>
          </div>
          <div className="flex gap-2">
            {/* Not offered until approved: pressing it asked for the phone's
                location, then failed. The reason is the status line above. */}
            <Button
              disabled={busy || busyStatus || notApproved || documentsBlocked}
              aria-describedby={notApproved ? "approval-status" : documentsBlocked ? "document-expiry-status" : undefined}
              onClick={() => void setStatus("ONLINE")}
              className={online ? "" : "opacity-90"}
            >
              Go online
            </Button>
            <Button
              variant="outline"
              disabled={busy || busyStatus}
              onClick={() => void setStatus("OFFLINE")}
            >
              Go offline
            </Button>
          </div>
        </div>

        {/* Job request alerts */}
        {alerts.length > 0 && (
          <section className="rounded-2xl border border-sky-400/25 bg-sky-400/10 p-4">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary">
              <Bell className="h-4 w-4" />
              Live job alerts
            </h2>
            <ul className="space-y-2">
              {alerts.map((a) => (
                <li key={a.id} className="text-sm text-primary">
                  <span className="font-medium">{a.title}</span>
                  <span className="text-primary"> — {a.body}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {notice && <p role="status" className="card-surface p-4 text-sm">{notice}</p>}
        {/* Earnings summary */}
        {earnings && (
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-muted">
                Today
              </p>
              <p className="mt-1">
                <Money amount={earnings.today.net} size="md" />
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {earnings.today.trips} {earnings.today.trips === 1 ? "trip" : "trips"}
              </p>
            </div>
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-muted">
                7 days
              </p>
              <p className="mt-1">
                <Money amount={earnings.week.net} size="md" />
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {earnings.week.trips} {earnings.week.trips === 1 ? "trip" : "trips"}
              </p>
            </div>
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-muted">
                All time
              </p>
              <p className="mt-1">
                <Money amount={earnings.allTime.net} size="md" />
              </p>
              <p className="mt-0.5 text-xs text-muted">
                Keep {Math.round(earnings.keepRate * 100)}%
              </p>
            </div>
          </div>
        )}

        {earnings?.cohort && <p className="text-xs text-muted">Trip earnings: {earnings.cohort}.{earnings.checkedAt ? ` Checked at ${new Date(earnings.checkedAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}.` : ""}</p>}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Your payouts</h2>
          {payoutError && <p role="alert" className="text-sm text-warning">{payoutError}</p>}
          {payouts ? <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Accrued · unsettled", payouts.balance.unsettledCents],
                ["Available for payout", payouts.balance.readyCents],
                ["Transfer awaiting outcome", payouts.balance.inFlightCents],
                ["Paid out · recorded", payouts.balance.paidCents],
              ].map(([label, cents]) => <div key={label} className="card-surface p-4"><p className="text-xs text-muted">{label}</p><Money amount={Number(cents) / 100} /></div>)}
            </div>
            <p className="text-sm text-muted">Accrued funds come from orders still in progress. Available funds can be paid once settlement requirements are met. Transfers awaiting an outcome remain separate from paid records. Your bank controls when a paid transfer appears.</p>
            {payouts.checkedAt && <p className="text-xs text-muted">Payout balance checked at {new Date(payouts.checkedAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}.</p>}
            <p className="text-sm text-muted">Scheduled payout date: not confirmed in these records. Contact support for the next payout run.</p>
            {payouts.balance.readyCents < 0 && <p className="text-sm text-warning">Your available balance needs reconciliation. Contact support before requesting a payout.</p>}
            {payouts.recent.length > 0 && <ul className="space-y-2">{payouts.recent.map(p => <li key={p.reference} className="card-surface p-3 text-sm">{formatPayoutStatus(p.status)} · <Money amount={p.amountCents / 100} /> · Ref {p.reference}</li>)}</ul>}
          </> : !payoutError ? <p className="text-sm text-muted" role="status">Loading your payout balance…</p> : null}
        </section>

        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-danger" role="alert">
            {error}
          </p>
        )}

        {!online && !busyStatus && (
          <div className="rounded-2xl border border-sky-400/25 bg-sky-400/10 px-4 py-3 text-sm text-primary">
            You are offline. Go online to receive ride and delivery requests.
          </div>
        )}

        {/* Active assignment */}
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Navigation className="h-5 w-5 text-primary" />
            Active trip
          </h2>
          {(driver?.bookings || []).length === 0 ? (
            <div className="card-surface p-6 text-center text-sm text-muted">
              No active assignment. Accept a job below.
            </div>
          ) : (
            <ul className="space-y-3">
              {(driver?.bookings || []).map((j) => {
                const pickup = asPlace(j.pickup);
                const dropoff = asPlace(j.dropoff);
                const needsOtp = j.status === "ASSIGNED" || (j.status === "ARRIVED" && j.type !== "RIDE");
                const timing = j.status === "ASSIGNED" ? j.handover?.pickup : j.handover?.delivery;
                const codeExpired = Boolean(timing && (!timing.valid || timing.expiresAt && Date.parse(timing.expiresAt) <= now));
                const target = j.status === "ASSIGNED" ? pickup : dropoff;
                const navigation = target && Number.isFinite(target.lat) && Number.isFinite(target.lng)
                  ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${target.lat},${target.lng}`)}&travelmode=driving` : null;
                return (
                  <li key={j.id} className="card-surface space-y-4 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">{typeLabel(j.type)}</p>
                          <span className="status-badge" style={{ color: "var(--text)" }}>{statusLabel(j.status)}</span>
                        </div>
                        <p className="mt-1 text-sm text-muted">
                          {j.user?.name}{j.user?.phone ? ` · ${j.user.phone}` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <Money amount={(j.earnCents ?? 0) / 100} />
                        <p className="text-xs text-muted">you earn</p>
                      </div>
                    </div>
                    <div className="space-y-2 text-sm">
                      <p className="flex gap-2">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        {pickup?.address || "Pickup"}
                      </p>
                      <p className="flex gap-2">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        {dropoff?.address || "Dropoff"}
                      </p>
                      {/* A closed gate is the commonest reason a delivery fails.
                          Quick replies mean this can be answered without typing. */}
                      {pickup?.instructions && <p className="text-muted">Pickup directions: {pickup.instructions}</p>}
                      {dropoff?.instructions && <p className="text-muted">Destination directions: {dropoff.instructions}</p>}
                      {j.vehicleIdentity && <p className="text-muted">Vehicle assigned: {[j.vehicleIdentity.vehicleMake, j.vehicleIdentity.vehicleModel, j.vehicleIdentity.vehicleColour].filter(Boolean).join(" ") || j.vehicleIdentity.vehicle}{j.vehicleIdentity.plate ? ` · Registration ${j.vehicleIdentity.plate}` : ""}</p>}
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => void helpWithJob(j, "chat")}>Message customer</Button>
                    </div>

                    {needsOtp && (
                      <div className="rounded-xl border border-foreground/10 bg-background/30 p-3">
                        <p className="mb-2 text-xs text-muted">
                          {j.status==="ASSIGNED"?(j.type==="RIDE"?"Enter the passenger pickup code":"Enter the sender or merchant pickup code"):"Enter the recipient delivery code"}
                        </p>
                        {codeExpired ? <p role="status" className="mb-2 text-sm text-warning">The code has expired or needs renewal. Ask the customer or merchant to refresh it before verification.</p> : timing?.expiresAt ? <p className="mb-2 text-xs text-muted">Code expires at {new Date(timing.expiresAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}.</p> : null}
                        <input
                          className="input-field font-mono tracking-[0.3em]"
                          placeholder="6-digit code" aria-label="Handover code"
                          inputMode="numeric" autoComplete="one-time-code" disabled={busy}
                          maxLength={6}
                          value={otpInputs[j.id] || ""}
                          onChange={(e) =>
                            setOtpInputs((s) => ({
                              ...s,
                              [j.id]: e.target.value.replace(/\D/g, ""),
                            }))
                          }
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {j.status === "ASSIGNED" && (
                        <Button
                          size="sm"
                          disabled={busy || codeExpired || (otpInputs[j.id] || "").length !== 6}
                          onClick={() => void jobAction(j.id, "start")}
                        >
                          <Play className="h-4 w-4" />
                          Verify pickup & start
                        </Button>
                      )}
                      {j.status==="IN_PROGRESS" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void jobAction(j.id, "arrive")}
                        >
                          <MapPinned className="h-4 w-4" />
                          I&apos;m outside
                        </Button>
                      )}
                      {j.status==="ARRIVED" && (
                        <Button
                          size="sm"
                          disabled={
                            busy ||
                            (needsOtp && codeExpired) ||
                            (needsOtp &&
                              !j.otpVerified &&
                              (otpInputs[j.id] || "").length !== 6)
                          }
                          onClick={() =>
                            void jobAction(
                              j.id,
                              "complete",
                              otpInputs[j.id],
                            )
                          }
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {j.type==="RIDE"?"Complete ride":"Verify delivery & complete"}
                        </Button>
                      )}
                      {/* Releasing a job is only allowed before it starts; once it
                          has, the server refuses and support has to step in, so
                          the button that could only fail is replaced by the way
                          that works. */}
                      {j.status === "ASSIGNED" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void jobAction(j.id, "cancel")}
                        >
                          Release job
                        </Button>
                      ) : (
                        <Link href={`/support?bookingId=${encodeURIComponent(j.id)}`} className={buttonClassName({ size: "sm", variant: "outline" })}>
                          Problem? Contact support
                        </Link>
                      )}
                      {navigation && <a href={navigation} target="_blank" rel="noopener noreferrer" className={buttonClassName({ size: "sm", variant: "outline" })}>{j.status === "ASSIGNED" ? "Navigate to pickup" : "Navigate to destination"}</a>}
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => { setIncidentJob(incidentJob === j.id ? null : j.id); setIncidentDetail(""); }}>Report incident</Button>
                      <Link href={`/support?bookingId=${encodeURIComponent(j.id)}&category=SAFETY`} className={buttonClassName({ size: "sm", variant: "ghost" })}>Safety support</Link>
                      <Link href={`/track/${j.id}`} className={buttonClassName({ size: "sm", variant: "ghost" })}>
                        Map
                      </Link>
                    </div>
                    {incidentJob === j.id && <div className="space-y-3">
                      <p className="text-sm text-muted">{SAFETY_NOTICE}</p>
                      <label className="block text-sm">Describe the incident<textarea className="input-field mt-2" value={incidentDetail} onChange={e => setIncidentDetail(e.target.value)} disabled={busy} maxLength={4000} rows={3} /></label>
                      <Button size="sm" disabled={busy || incidentDetail.trim().length < 10} onClick={() => void helpWithJob(j, "incident")}>Send incident report</Button>
                    </div>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Open marketplace jobs */}
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Wallet className="h-5 w-5 text-primary" />
            Nearby requests
          </h2>
          {jobs.length === 0 ? (
            <div className="card-surface p-8 text-center text-sm text-muted">
              {!jobsLoaded ? (
                <Loader2 className="mx-auto h-5 w-5 animate-spin" />
              ) : (
                "No open jobs. Customers booking rides and deliveries appear here."
              )}
            </div>
          ) : (
            <ul className="space-y-2">
              {jobs.map((j) => {
                const pickup = asPlace(j.pickup);
                return (
                  <li
                    key={j.id}
                    className="card-surface flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div className="min-w-0">
                      {/* The customer's name and exact address come with the job
                          once it is accepted; before that, where to collect,
                          the area it goes to and how far (lib/driver-view.ts). */}
                      <p className="font-semibold">
                        {j.store ?? (j.type === "RIDE" ? "Ride" : "Delivery")}
                      </p>
                      <p className="text-sm text-muted">
                        {pickup?.address || "Pickup"} → {j.dropoffArea || "Nearby"}
                        {typeof j.tripKm === "number" ? ` · ${j.tripKm} km trip` : ""}{typeof j.pickupKm === "number" ? ` · ${j.pickupKm} km to pickup` : ""}
                      </p>
                      <p className="text-xs text-muted">
                        {j.paymentStatus === "PAID" ? (
                          <span className="font-medium text-primary">PAID</span>
                        ) : (
                          j.paymentStatus
                        )}{" "}
                        ·{" "}
                        <span className="text-primary">
                          R {((j.earnCents ?? 0) / 100).toFixed(2)}
                        </span>{" "}
                        you earn
                      </p>
                      {j.offer && (() => {
                        const left = Math.max(0, Math.ceil((new Date(j.offer.expiresAt).getTime() - now) / 1000));
                        return <p className="mt-1 text-xs font-semibold text-warning" role="timer">Offered to you · {left > 0 ? `${left}s to accept` : "expiring"}</p>;
                      })()}
                      {j.claimable === false && <p className="mt-1 text-xs text-muted">{j.claimReason==="awaiting_offer"?"Offer closed. Waiting for dispatch to issue a fresh offer.":"Offered to another General first. A new offer will appear if it becomes available."}</p>}
                    </div>
                    <div className="flex gap-2">
                      {j.offer && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void jobAction(j.id, "decline")}>
                          Decline
                        </Button>
                      )}
                      <Button
                        size="sm"
                        disabled={busy || notApproved || driver?.status !== "ONLINE" || j.claimable === false || Boolean(j.offer && Date.parse(j.offer.expiresAt) <= now)}
                        onClick={() => void jobAction(j.id, "accept")}
                      >
                        Accept
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </PortalShell>
  );
}

/**
 * Send a fresh position before acting on a job. The server checks the
 * General is near the pickup or drop-off with a recent fix, and a phone that
 * had been asleep on the drive had none, so "arrived" was refused at the door.
 * Best effort: if no fix comes, the server's own answer stands.
 */
async function sendFreshFix(lastSent: { current: number }, scopeCurrent: () => boolean) {
  if (!scopeCurrent() || Date.now() - lastSent.current < 10000 || !navigator.geolocation) return;
  try {
    const position = await new Promise<GeolocationPosition>((resolve, reject) =>
      // Short: alongside the page's own watch this can stall in Chromium, and
      // a General at the door should not wait on it. A fix up to 10s old will do.
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 3000, maximumAge: 10000 }));
    if (!scopeCurrent()) return;
    lastSent.current = Date.now();
    await apiFetch("/api/drivers/me", { method: "PATCH", body: JSON.stringify({ currentLat: position.coords.latitude, currentLng: position.coords.longitude, accuracy: position.coords.accuracy }) });
  } catch { /* the server says why if it still cannot act */ }
}

function formatPayoutStatus(status: string) {
  return status === "RECORDED" ? "Paid out · recorded" : status === "PENDING" ? "Transfer awaiting outcome" : status === "REVERSED" ? "Payout reversed" : status === "FAILED" ? "Transfer failed" : "Payout status needs review";
}
