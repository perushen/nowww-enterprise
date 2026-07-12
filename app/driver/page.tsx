"use client";

import { useCallback, useEffect, useState } from "react";
import { PortalShell } from "@/components/portals/portal-shell";
import { RegisterForm } from "@/components/portals/register-form";
import { Button } from "@/components/ui/button";
import { useSession, apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";

const nav = [
  { href: "/driver", label: "Dashboard" },
  { href: "/join", label: "All portals" },
];

type Job = {
  id: string;
  type: string;
  status: string;
  total: number;
  paymentStatus?: string;
  pickup?: { address?: string };
  dropoff?: { address?: string };
  user?: { name: string; phone: string };
};

export default function DriverPortalPage() {
  const session = useSession();
  const [driver, setDriver] = useState<{
    id: string;
    vehicle: string;
    status: string;
    bookings?: Job[];
  } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signedIn = Boolean(session.userId && session.role === "DRIVER");

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    setError(null);
    try {
      const me = await apiFetch("/api/drivers/me");
      const meData = await me.json();
      if (me.ok) setDriver(meData.driver);
      else setError(meData.error || "Not onboarded");

      const j = await apiFetch("/api/drivers/jobs");
      const jData = await j.json();
      if (j.ok) setJobs(jData.jobs || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }, [signedIn]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 8000);
    return () => clearInterval(t);
  }, [refresh]);

  async function setStatus(status: "ONLINE" | "OFFLINE") {
    setBusy(true);
    try {
      await apiFetch("/api/drivers/me", {
        method: "PATCH",
        body: JSON.stringify({
          status,
          currentLat: -29.85 + Math.random() * 0.05,
          currentLng: 31.02 + Math.random() * 0.05,
        }),
      });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function accept(bookingId: string) {
    setBusy(true);
    try {
      const res = await apiFetch("/api/drivers/jobs", {
        method: "POST",
        body: JSON.stringify({ bookingId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Accept failed");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  if (!signedIn) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <h1 className="mb-2 text-3xl font-bold">Driver onboarding</h1>
        <p className="mb-6 text-gray-400">
          Independent driver app: go online and claim marketplace jobs.
        </p>
        <RegisterForm role="DRIVER" redirectTo="/driver" />
      </div>
    );
  }

  return (
    <PortalShell title="Driver" accent="#60a5fa" nav={nav}>
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Driver dashboard</h1>
            <p className="mt-1 text-gray-400">
              {driver?.vehicle || "Vehicle"} · status{" "}
              <span className="text-primary">{driver?.status || "…"}</span>
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              disabled={busy}
              onClick={() => void setStatus("ONLINE")}
              className={driver?.status === "ONLINE" ? "" : "opacity-80"}
            >
              Go online
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void setStatus("OFFLINE")}
            >
              Go offline
            </Button>
          </div>
        </div>

        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </p>
        )}

        <section>
          <h2 className="mb-3 text-lg font-semibold">Available jobs</h2>
          {jobs.length === 0 ? (
            <div className="card-surface p-8 text-center text-gray-500">
              No open jobs. When customers book rides/deliveries, they appear
              here.
            </div>
          ) : (
            <ul className="space-y-2">
              {jobs.map((j) => (
                <li
                  key={j.id}
                  className="card-surface flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div>
                    <p className="font-semibold">
                      {j.type} · {j.user?.name}
                    </p>
                    <p className="text-sm text-gray-400">
                      {(j.pickup as { address?: string } | undefined)?.address ||
                        "Pickup"}{" "}
                      →{" "}
                      {(j.dropoff as { address?: string } | undefined)
                        ?.address || "Dropoff"}
                    </p>
                    <p className="text-xs text-gray-500">
                      {j.paymentStatus} · {formatZar(j.total)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    disabled={busy || driver?.status === "OFFLINE"}
                    onClick={() => void accept(j.id)}
                  >
                    Accept
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-lg font-semibold">My active jobs</h2>
          {(driver?.bookings || []).length === 0 ? (
            <p className="text-sm text-gray-500">No active assignments.</p>
          ) : (
            <ul className="space-y-2">
              {(driver?.bookings || []).map((j) => (
                <li key={j.id} className="card-surface p-4 text-sm">
                  <p className="font-medium">
                    {j.type} · {j.status}
                  </p>
                  <p className="text-gray-400">{formatZar(j.total)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PortalShell>
  );
}
