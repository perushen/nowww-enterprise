"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/store";
import { ageInWords } from "@/components/admin/labels";

/** The shape app/api/admin/_lib/system-health.ts returns. */
export type SystemHealth = {
  sweep: { configured: boolean; lastRanAt: string | null; minutesAgo: number | null; stalled: boolean; unreadable: boolean };
  push: {
    pending: number; failed: number; abandoned: number; oldestDueAgeSeconds: number | null;
    workerStalled: boolean; webPushConfigured: boolean; activeDevices: number;
  } | null;
  webhook: { provider: string; lastAt: string | null; measured: boolean };
};

type Tone = "ok" | "warn" | "bad";

const toneClass: Record<Tone, string> = {
  ok: "border-foreground/10 bg-foreground/[0.03]",
  warn: "border-amber-400/40 bg-amber-400/[0.06]",
  bad: "border-danger/40 bg-danger/[0.06]",
};
const dotClass: Record<Tone, string> = { ok: "bg-primary", warn: "bg-warning", bad: "bg-danger" };

function Tile({ label, tone, headline, detail }: { label: string; tone: Tone; headline: string; detail: string }) {
  return (
    <div className={`min-w-0 rounded-xl border p-3 ${toneClass[tone]}`}>
      <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-muted">
        <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${dotClass[tone]}`} />
        {label}
      </p>
      <p className={`mt-1 text-sm font-semibold ${tone === "bad" ? "text-danger" : tone === "warn" ? "text-warning" : ""}`}>
        {headline}
      </p>
      <p className="mt-0.5 text-xs text-muted">{detail}</p>
    </div>
  );
}

function since(iso: string | null, now: number) {
  if (!iso) return null;
  return ageInWords(Math.round((now - new Date(iso).getTime()) / 1000));
}

export function describeSweep(sweep: SystemHealth["sweep"], now = Date.now()): { tone: Tone; headline: string; detail: string } {
  if (sweep.unreadable) {
    return {
      tone: "bad",
      headline: "Cannot read the sweep's receipt",
      detail: "The OpsHeartbeat table is missing or unreachable — usually migrations not applied.",
    };
  }
  if (!sweep.lastRanAt) {
    return {
      tone: "bad",
      headline: "Never ran",
      detail: `Nothing is calling /api/cron/recovery${sweep.configured ? "" : " (CRON_SECRET is not set)"}: lapsed offers, stuck dispatch, overdue stores and failed refunds are not retried on their own. Watch this page instead.`,
    };
  }
  const ago = since(sweep.lastRanAt, now);
  if (sweep.stalled) {
    return {
      tone: "bad",
      headline: `Last ran ${ago} ago — stalled`,
      detail: "It should run every few minutes. Until it does, stuck orders and refunds are not recovered automatically.",
    };
  }
  return { tone: "ok", headline: `Last ran ${ago} ago`, detail: "Recovers lapsed offers, stuck dispatch and failed refunds." };
}

export function describePush(push: SystemHealth["push"]): { tone: Tone; headline: string; detail: string } {
  if (!push) return { tone: "warn", headline: "Unknown", detail: "The push queue could not be read." };
  const waiting = push.pending + push.failed;
  const headline = waiting === 0 ? "Queue empty" : `${waiting} waiting${push.oldestDueAgeSeconds != null ? ` · oldest due ${ageInWords(push.oldestDueAgeSeconds)}` : ""}`;
  const notes = [
    push.workerStalled ? "The push worker is not running — nobody is being notified on their phone." : null,
    push.abandoned > 0 ? `${push.abandoned} abandoned.` : null,
    push.webPushConfigured ? null : "Browser push is off (no VAPID keys): only an open tab sees an alert.",
    `${push.activeDevices} device${push.activeDevices === 1 ? "" : "s"} registered.`,
  ].filter(Boolean);
  return {
    tone: push.workerStalled ? "bad" : !push.webPushConfigured || push.abandoned > 0 ? "warn" : "ok",
    headline,
    detail: notes.join(" "),
  };
}

export function describeWebhook(webhook: SystemHealth["webhook"], now = Date.now()): { tone: Tone; headline: string; detail: string } {
  const name = webhook.provider === "paystack" ? "Paystack" : "Stripe";
  if (!webhook.measured) return { tone: "warn", headline: "Unknown", detail: `Could not read when ${name} last reached us.` };
  if (!webhook.lastAt) {
    return {
      tone: "warn",
      headline: "Never received",
      detail: `No signed ${name} webhook has arrived here, so a paid order may not confirm on its own.`,
    };
  }
  return {
    tone: "ok",
    headline: `Last received ${since(webhook.lastAt, now)} ago`,
    detail: `${name}, signature verified. ${new Date(webhook.lastAt).toLocaleString("en-ZA")}.`,
  };
}

/** Read-only. Renders whatever the caller last fetched, so it refreshes with the page. */
export function SystemHealthStrip({ health, checkedAt }: { health: SystemHealth; checkedAt: string }) {
  // Ages are measured from when the server answered, so a re-render cannot drift them.
  const now = new Date(checkedAt).getTime();
  const sweep = describeSweep(health.sweep, now);
  const push = describePush(health.push);
  const webhook = describeWebhook(health.webhook, now);
  return (
    <section aria-label="System health" className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">System health</h2>
        <Link href="/admin/milestones" className="text-xs text-primary hover:underline">Details</Link>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Tile label="Recovery sweep" {...sweep} />
        <Tile label="Push queue" {...push} />
        <Tile label="Payment webhook" {...webhook} />
      </div>
    </section>
  );
}

/** For a page that does not already fetch live operations. */
export function SystemHealthStripLoader({ refreshMs = 10_000 }: { refreshMs?: number }) {
  const [data, setData] = useState<{ health: SystemHealth; checkedAt: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await apiFetch("/api/admin/system-health", { cache: "no-store" });
        if (!res.ok) throw new Error("unavailable");
        const json = await res.json();
        if (!cancelled) { setData(json); setFailed(false); }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), refreshMs);
    return () => { cancelled = true; clearTimeout(initial); clearInterval(timer); };
  }, [refreshMs]);

  if (data) return <SystemHealthStrip health={data.health} checkedAt={data.checkedAt} />;
  if (failed) return <p className="text-xs text-warning" role="alert">System health could not be read.</p>;
  return null;
}
