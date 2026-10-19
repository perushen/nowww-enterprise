"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, useSession } from "@/lib/store";
import { ageInWords } from "@/components/admin/labels";
import type { SystemHealth, WorkerReceipt } from "@/app/api/admin/_lib/system-health";
export type { SystemHealth } from "@/app/api/admin/_lib/system-health";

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

export function describeWorker(receipt: (WorkerReceipt & { paymentRecoveryDeferred?: number | null }) | undefined, kind: "operations" | "push", now = Date.now()): { tone: Tone; headline: string; detail: string } {
  const deferred = kind === "operations" && (receipt?.paymentRecoveryDeferred ?? 0) > 0 ? ` ${receipt!.paymentRecoveryDeferred} job${receipt!.paymentRecoveryDeferred === 1 ? "" : "s"} deferred to financial recovery.` : "";
  const purpose = kind === "operations"
    ? `Nonfinancial maintenance: offers, dispatch, stock holds and document reminders. It does not run refunds or payouts.${deferred}`
    : "Scheduler execution only. A receipt does not prove provider acceptance or device delivery.";
  if (!receipt || receipt.unreadable) return { tone: "warn", headline: "Receipt unavailable", detail: `Worker health is unknown. ${purpose}` };
  if (receipt.invalidTimestamp) return { tone: "bad", headline: "Invalid receipt time", detail: `Check the worker clock and receipt. ${purpose}` };
  if (!receipt.lastRanAt) return { tone: "bad", headline: "No receipt recorded", detail: `No scheduler execution receipt is available. ${purpose}` };
  const ago = since(receipt.lastRanAt, now);
  if (receipt.stalled) return { tone: "bad", headline: `Last ran ${ago} ago — stalled`, detail: `No receipt within 15 minutes. ${purpose}` };
  if (receipt.errorCount !== null && receipt.errorCount > 0) return { tone: "bad", headline: `Last run: ${receipt.errorCount} failure${receipt.errorCount === 1 ? "" : "s"}`, detail: `Receipt ${ago} ago; inspect worker failures. ${purpose}` };
  return { tone: receipt.errorCount === null ? "warn" : "ok", headline: `Last ran ${ago} ago`, detail: `${receipt.errorCount === null ? "Run failure count is unknown. " : ""}${purpose}` };
}

export function describeSweep(sweep: SystemHealth["sweep"], now = Date.now()): { tone: Tone; headline: string; detail: string } {
  if (sweep.unreadable) {
    return {
      tone: "bad",
      headline: "Cannot read the sweep's receipt",
      detail: "The OpsHeartbeat table is missing or unreachable — usually migrations not applied.",
    };
  }
  if (sweep.invalidTimestamp) return { tone: "bad", headline: "Invalid receipt time", detail: "Check the financial recovery worker clock and receipt before relying on automatic recovery." };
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

export function describePush(push: SystemHealth["push"], scheduler?: WorkerReceipt): { tone: Tone; headline: string; detail: string } {
  if (!push) return { tone: "warn", headline: "Unknown", detail: "The push queue could not be read." };
  const waiting = push.pending + push.failed;
  const headline = waiting === 0 ? "Queue empty" : `${waiting} waiting${push.oldestDueAgeSeconds != null ? ` · oldest due ${ageInWords(push.oldestDueAgeSeconds)}` : ""}`;
  const schedulerUnknown = !scheduler || scheduler.unreadable;
  const schedulerBad = !!scheduler && !scheduler.unreadable && (scheduler.stalled || scheduler.invalidTimestamp || (scheduler.errorCount ?? 0) > 0);
  const notes = [
    push.workerStalled || schedulerBad ? `${headline}. Scheduler receipt or queue needs attention; delivery is unverified.` : null,
    schedulerUnknown ? "Scheduler receipt is unavailable; an empty queue does not prove it is running." : null,
    push.abandoned > 0 ? `${push.abandoned} abandoned.` : null,
    push.webPushConfigured ? null : "Browser push is not configured; use the in-app inbox.",
    `${push.activeDevices} device${push.activeDevices === 1 ? "" : "s"} registered.`,
    "Queue counts do not prove provider acceptance or device delivery.",
  ].filter(Boolean);
  return {
    tone: push.workerStalled || schedulerBad ? "bad" : schedulerUnknown || !push.webPushConfigured || push.abandoned > 0 ? "warn" : "ok",
    headline: schedulerBad ? "Scheduler needs attention" : push.workerStalled ? "Delivery queue delayed" : headline,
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
  const operations = describeWorker(health.operations, "operations", now);
  const pushScheduler = describeWorker(health.pushScheduler, "push", now);
  const push = describePush(health.push, health.pushScheduler);
  const webhook = describeWebhook(health.webhook, now);
  return (
    <section aria-label="System health" className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">System health</h2>
        <Link href="/admin/milestones" className="text-xs text-primary hover:underline">Details</Link>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Tile label="Operations worker" {...operations} />
        <Tile label="Push scheduler" {...pushScheduler} />
        <Tile label="Financial recovery" {...sweep} />
        <Tile label="Push queue" {...push} />
        <Tile label="Payment webhook" {...webhook} />
      </div>
    </section>
  );
}

/** For a page that does not already fetch live operations. */
export function SystemHealthStripLoader({ refreshMs = 10_000 }: { refreshMs?: number }) {
  const owner = useSession(s => s.userId);
  const role = useSession(s => s.role);
  if (!owner) return null;
  // Local role scopes cached data; the server authorizes ADMIN_EMAILS operators,
  // including those with legacy USER profiles. It never grants access here.
  return <OwnedHealthStripLoader key={`${owner}:${role}`} owner={owner} role={role} refreshMs={refreshMs} />;
}

function OwnedHealthStripLoader({ owner, role, refreshMs }: { owner: string; role: string; refreshMs: number }) {
  const [data, setData] = useState<{ health: SystemHealth; checkedAt: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    let request: AbortController | null = null;
    const current = () => active.current && useSession.getState().userId === owner && useSession.getState().role === role;
    async function load() {
      if (!current() || request) return;
      const controller = new AbortController();
      request = controller;
      try {
        const res = await apiFetch("/api/admin/system-health", { cache: "no-store", signal: controller.signal });
        if (!current() || controller.signal.aborted) return;
        if (res.status === 401 || res.status === 403) setData(null);
        if (!res.ok) throw new Error("unavailable");
        const json = await res.json();
        if (current() && !controller.signal.aborted) { setData(json); setFailed(false); }
      } catch {
        if (current() && !controller.signal.aborted) setFailed(true);
      } finally {
        if (request === controller) request = null;
      }
    }
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), refreshMs);
    return () => { active.current = false; request?.abort(); clearTimeout(initial); clearInterval(timer); };
  }, [refreshMs, owner, role]);

  if (data) return <div className="space-y-2">{failed && <p className="text-xs text-warning" role="alert">System health refresh failed. Showing stale results checked {new Date(data.checkedAt).toLocaleString("en-ZA")}.</p>}<SystemHealthStrip health={data.health} checkedAt={data.checkedAt} /></div>;
  if (failed) return <p className="text-xs text-warning" role="alert">System health could not be read.</p>;
  return null;
}
