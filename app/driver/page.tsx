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
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { ChatOpenButton } from "@/components/chat/chat-open-button";
import { Money } from "@/components/ui/money";
import { useSession, apiFetch } from "@/lib/store";
import { asPlace } from "@/lib/utils";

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
};

type Earnings = {
  today: { trips: number; gross: number; net: number };
  week: { trips: number; gross: number; net: number };
  allTime: { trips: number; gross: number; net: number };
  keepRate: number;
};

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
  const [driver, setDriver] = useState<{
    id: string;
    vehicle: string;
    status: string;
    approvalStatus?: string;
    approvalNote?: string | null;
    bookings?: Job[];
  } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [alerts, setAlerts] = useState<Notif[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});

  const gpsLastSent=useRef(0);
  const [dispatch, setDispatch] = useState<{ visible: boolean; reason: string; message: string } | null>(null);
  const [gpsStatus,setGpsStatus]=useState("Location sharing is off.");
  const signedIn = Boolean(session.userId && session.role === "DRIVER");

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    setError(null);
    try {
      const [me, j, e, n] = await Promise.all([
        apiFetch("/api/drivers/me"),
        apiFetch("/api/drivers/jobs"),
        apiFetch("/api/drivers/earnings"),
        apiFetch("/api/notifications?take=8"),
      ]);
      const meData = await me.json();
      if (me.ok) { setDriver(meData.driver); setDispatch(meData.dispatch ?? null); }
      else setError(meData.error || "Not onboarded");

      const jData = await j.json();
      if (j.ok) setJobs(jData.jobs || []);

      const eData = await e.json();
      if (e.ok) setEarnings(eData.earnings);

      const nData = await n.json();
      if (n.ok) {
        const list: Notif[] = (nData.notifications || []).filter(
          (x: Notif) =>
            x.type === "JOB_REQUEST" ||
            x.type === "JOB_PAID" ||
            !x.read,
        );
        setAlerts(list.slice(0, 6));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }, [signedIn]);

  useEffect(() => {
    const initial = setTimeout(() => void refresh(), 0);
    const t = setInterval(() => void refresh(), 4000);
    return () => { clearTimeout(initial); clearInterval(t); };
  }, [refresh]);

  useEffect(() => {
    if (!signedIn) router.replace("/onboard/driver");
  }, [signedIn, router]);

  const driverStatus=driver?.status;
  useEffect(()=>{
    if(!signedIn || !driverStatus || !["ONLINE","BUSY"].includes(driverStatus))return;
    if(!navigator.geolocation)return;
    const send=(position:GeolocationPosition)=>{
      if(Date.now()-gpsLastSent.current<5000)return;
      gpsLastSent.current=Date.now();
      void apiFetch("/api/drivers/me",{method:"PATCH",body:JSON.stringify({currentLat:position.coords.latitude,currentLng:position.coords.longitude,accuracy:position.coords.accuracy})}).then(res=>setGpsStatus(res.ok?"Sharing your current GPS location.":"GPS update rejected. Check location accuracy.")).catch(()=>setGpsStatus("Location update failed. Check connectivity."));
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
    return ()=>{navigator.geolocation.clearWatch(watcher);clearInterval(heartbeat);};
  },[signedIn,driverStatus]);
  async function setStatus(status: "ONLINE" | "OFFLINE") {
    setBusy(true);
    try {
      setError(null);
      let location = {};
      if (status === "ONLINE") {
        if (!navigator.geolocation) throw new Error("Location is unavailable on this device.");
        const position = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }));
        location = { currentLat: position.coords.latitude, currentLng: position.coords.longitude, accuracy: position.coords.accuracy };
      }
      const response = await apiFetch("/api/drivers/me", { method: "PATCH", body: JSON.stringify({ status, ...location }) });
      // The server's refusals are written for the General ("awaiting NOWWW
      // approval", "finish your current job first"); "please try again" in
      // their place only invited pressing it again.
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(typeof data?.error === "string" && data.error ? data.error : "Your availability could not be updated. Please try again.");
      }
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Allow location access to go online."); } finally {
      setBusy(false);
    }
  }

  async function jobAction(
    bookingId: string,
    action: "accept" | "start" | "arrive" | "complete" | "cancel",
    otp?: string,
  ) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/drivers/jobs", {
        method: "POST",
        body: JSON.stringify({
          bookingId,
          action,
          ...(otp || otpInputs[bookingId] ? { otp:otp || otpInputs[bookingId] } : {}),
        }),
      });
      const data = await res.json();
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
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  if (!signedIn) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">
        Opening General onboarding…
      </div>
    );
  }

  const online = driver?.status === "ONLINE";
  const notApproved = Boolean(driver && driver.approvalStatus !== "APPROVED");
  const busyStatus = driver?.status === "BUSY";

  return (
    <PortalShell title="General" accent="#60a5fa" nav={nav}>
      <div className="space-y-8">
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
                Live · Generals ecosystem
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight">General</h1>
            <p className="mt-1 text-sm text-muted">
              {driver?.vehicle || "Vehicle"} ·{" "}
              <span className="font-medium text-primary">
                {driver?.status || "…"}
              </span>
            </p>
          </div>
          <div className="flex gap-2">
            {/* Not offered until approved: pressing it asked for the phone's
                location, then failed. The reason is the status line above. */}
            <Button
              disabled={busy || busyStatus || notApproved}
              aria-describedby={notApproved ? "approval-status" : undefined}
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
                {earnings.today.trips} trips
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
                {earnings.week.trips} trips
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
                const needsOtp = ["ARRIVED", "IN_PROGRESS", "ASSIGNED"].includes(
                  j.status,
                );
                return (
                  <li key={j.id} className="card-surface space-y-4 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">{j.type}</p>
                          <StatusBadge status={j.status} />
                        </div>
                        <p className="mt-1 text-sm text-muted">
                          {j.user?.name} · {j.user?.phone}
                        </p>
                      </div>
                      <Money amount={j.total} />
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
                      <ChatOpenButton bookingId={j.id} kind="CUSTOMER_DRIVER" label="Message customer" />
                    </div>

                    {needsOtp && (
                      <div className="rounded-xl border border-foreground/10 bg-background/30 p-3">
                        <p className="mb-2 text-xs text-muted">
                          {j.status==="ASSIGNED"?(j.type==="RIDE"?"Enter the passenger pickup code":"Enter the sender or merchant pickup code"):"Enter the recipient delivery code"}
                        </p>
                        <input
                          className="input-field font-mono tracking-[0.3em]"
                          placeholder="6-digit code" aria-label="Handover code"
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
                          disabled={busy}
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
                            (needsOtp &&
                              !j.otpVerified &&
                              (otpInputs[j.id] || "").length < 4)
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
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void jobAction(j.id, "cancel")}
                      >
                        Cancel
                      </Button>
                      <Link href={`/track/${j.id}`}>
                        <Button size="sm" variant="ghost">
                          Map
                        </Button>
                      </Link>
                    </div>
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
              {busy ? (
                <Loader2 className="mx-auto h-5 w-5 animate-spin" />
              ) : (
                "No open jobs. Customers booking rides and deliveries appear here."
              )}
            </div>
          ) : (
            <ul className="space-y-2">
              {jobs.map((j) => {
                const pickup = asPlace(j.pickup);
                const dropoff = asPlace(j.dropoff);
                return (
                  <li
                    key={j.id}
                    className="card-surface flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {j.type} · {j.user?.name}
                      </p>
                      <p className="text-sm text-muted">
                        {pickup?.address || "Pickup"} →{" "}
                        {dropoff?.address || "Dropoff"}
                      </p>
                      <p className="text-xs text-muted">
                        {j.paymentStatus === "PAID" ? (
                          <span className="font-medium text-primary">PAID</span>
                        ) : (
                          j.paymentStatus
                        )}{" "}
                        ·{" "}
                        <span className="text-primary">
                          {formatNet(j.total)}
                        </span>{" "}
                        est. net
                      </p>
                    </div>
                    <Button
                      size="sm"
                      disabled={busy || driver?.status === "OFFLINE"}
                      onClick={() => void jobAction(j.id, "accept")}
                    >
                      Accept
                    </Button>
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

function formatNet(total: number) {
  return `R ${(total * 0.8).toFixed(0)}`;
}
