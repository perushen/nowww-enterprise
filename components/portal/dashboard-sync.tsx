"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/store";

/** Each panel can keep its last data when another endpoint fails. */
export async function dashboardData<T>(path: string, signal: AbortSignal, fallback: string): Promise<T> {
  const response = await apiFetch(path, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : fallback);
  return data as T;
}

/** Polls never overlap; a refresh after an action supersedes any older read. */
export function useDashboardSync(enabled: boolean, load: (signal: AbortSignal) => Promise<string | null>) {
  const current = useRef<AbortController | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const run = useCallback(async (replace = false) => {
    if (!enabled) return;
    if (current.current) {
      if (!replace) return;
      current.current.abort();
    }
    const controller = new AbortController();
    current.current = controller;
    const timeout = setTimeout(() => {
      if (current.current !== controller) return;
      setSyncError("Dashboard updates took too long. Check your connection and retry.");
      controller.abort();
    }, 15000);
    try {
      const warning = await load(controller.signal);
      if (controller.signal.aborted) return;
      setSyncError(warning);
      if (!warning) setLastUpdated(new Date().toISOString());
    } catch {
      if (!controller.signal.aborted) setSyncError("Could not update your dashboard. Check your connection and retry.");
    } finally {
      clearTimeout(timeout);
      if (current.current === controller) current.current = null;
    }
  }, [enabled, load]);
  const refresh = useCallback(() => run(true), [run]);
  useEffect(() => {
    if (!enabled) return;
    const initial = setTimeout(() => void run(), 0);
    const interval = setInterval(() => void run(), 4000);
    return () => { clearTimeout(initial); clearInterval(interval); current.current?.abort(); current.current = null; };
  }, [enabled, run]);
  return { refresh, syncError, lastUpdated };
}

export function DashboardSync({ error, lastUpdated, onRetry }: {
  error: string | null; lastUpdated: string | null; onRetry: () => Promise<void>;
}) {
  if (!error) return <p className="rounded-xl border border-border px-4 py-3 text-sm text-muted" role="status">
    {lastUpdated ? "Dashboard up to date. Checking for updates automatically." : "Loading your dashboard…"}
  </p>;
  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-sm" role="alert">
    <div>
      <p className="text-warning">{error}</p>
      <p className="mt-1 text-xs text-muted">{lastUpdated ? "Some panels show the last received information." : "Information may be incomplete until the connection recovers."}</p>
    </div>
    <button type="button" className="action-secondary" onClick={() => void onRetry()}>Retry updates</button>
  </div>;
}
