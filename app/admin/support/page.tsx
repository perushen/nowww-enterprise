"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Message = {
  id: string; authorType: string; body: string; internal: boolean; createdAt: string;
};

type SupportCase = {
  id: string; reference: string; subject: string; category: string;
  severity: "LOW" | "NORMAL" | "HIGH" | "CRITICAL";
  status: string; assignedTo: string | null; bookingId: string | null; raisedAs: string;
  createdAt: string; resolution: string | null;
  raisedBy: { name: string; email: string; phone: string };
  booking: { id: string; type: string; status: string; paymentStatus: string } | null;
  messages: Message[];
};

type Report = {
  cases: SupportCase[];
  counts: { open: number; critical: number; unassigned: number };
  checkedAt: string;
};

const SEVERITY_TONE: Record<string, string> = {
  CRITICAL: "border-danger/50 bg-danger/[0.08] text-danger",
  HIGH: "border-amber-400/40 text-warning",
  NORMAL: "border-foreground/15 text-muted",
  LOW: "border-foreground/10 text-muted",
};

export default function AdminSupportPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showResolved, setShowResolved] = useState(false);

  const fetchQueue = useCallback(async (resolved: boolean) => {
    const res = await apiFetch(`/api/admin/support${resolved ? "?status=RESOLVED" : ""}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load the support queue");
    setReport(data);
    setError(null);
  }, []);

  const load = useCallback(async (resolved = showResolved) => {
    setLoading(true);
    try {
      await fetchQueue(resolved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the support queue");
    } finally {
      setLoading(false);
    }
  }, [fetchQueue, showResolved]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchQueue(false);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the support queue");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [fetchQueue]);

  async function act(caseId: string, action: string, extra: Record<string, unknown> = {}) {
    setBusy(caseId + action);
    setError(null);
    try {
      const res = await apiFetch("/api/admin/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId, action, body: drafts[caseId] ?? "", ...extra }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "That did not go through");
      setDrafts((d) => ({ ...d, [caseId]: "" }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not go through");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Support</h1>
          <p className="mt-1 text-muted">
            {report
              ? `${report.counts.open} open · ${report.counts.critical} critical · ${report.counts.unassigned} unassigned`
              : "Loading the queue"}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => { const next = !showResolved; setShowResolved(next); void load(next); }}
          >
            {showResolved ? "Show open" : "Show resolved"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      {report && report.counts.critical > 0 && !showResolved && (
        <p className="rounded-xl border border-danger/50 bg-danger/[0.08] p-4 text-sm text-danger" role="alert">
          {report.counts.critical} case{report.counts.critical === 1 ? "" : "s"} marked critical. Safety reports
          are always critical and are listed first.
        </p>
      )}

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {loading && !report ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : report && report.cases.length === 0 ? (
        <div className="card-surface p-10 text-center text-muted">
          {showResolved ? "No resolved cases." : "Nothing open. Every case has been dealt with."}
        </div>
      ) : (
        report?.cases.map((c) => (
          <article
            key={c.id}
            className={`rounded-2xl border p-5 ${c.severity === "CRITICAL" ? "border-danger/50 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">{c.subject}</h2>
                <p className="mt-1 font-mono text-xs text-muted">{c.reference}</p>
              </div>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${SEVERITY_TONE[c.severity]}`}>
                {c.severity.toLowerCase()}
              </span>
            </div>

            <p className="mt-2 text-sm text-muted">
              {c.category.toLowerCase().replace(/_/g, " ")} · raised as {c.raisedAs.toLowerCase()} ·{" "}
              {c.status.toLowerCase().replace(/_/g, " ")}
              {c.assignedTo ? ` · ${c.assignedTo}` : " · unassigned"}
            </p>
            <p className="mt-1 text-sm text-muted">
              {c.raisedBy.name} · {c.raisedBy.email} · {c.raisedBy.phone}
            </p>
            {c.booking && (
              <p className="mt-1 text-sm text-muted">
                Order {c.booking.id} · {c.booking.type} · {c.booking.status.toLowerCase()} ·{" "}
                {c.booking.paymentStatus.toLowerCase()}
              </p>
            )}

            <ol className="mt-3 space-y-2">
              {c.messages.map((m) => (
                <li
                  key={m.id}
                  className={`rounded-xl p-3 text-sm ${m.internal ? "border border-dashed border-foreground/20 bg-transparent" : "bg-background/40"}`}
                >
                  <span className="text-xs text-muted">
                    {m.authorType.toLowerCase()} · {new Date(m.createdAt).toLocaleString("en-ZA")}
                    {m.internal ? " · internal note, not shown to them" : ""}
                  </span>
                  <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                </li>
              ))}
            </ol>

            <div className="mt-4 space-y-2">
              <label className="sr-only" htmlFor={`draft-${c.id}`}>Reply, note or resolution</label>
              <textarea
                id={`draft-${c.id}`}
                value={drafts[c.id] ?? ""}
                onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                rows={3}
                placeholder="A reply goes to them. A note stays here. Resolving requires a reason they can read."
                className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy !== null} onClick={() => void act(c.id, "reply")}>
                  {busy === c.id + "reply" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Reply
                </Button>
                <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void act(c.id, "note")}>
                  Internal note
                </Button>
                {!c.assignedTo && (
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void act(c.id, "assign")}>
                    Assign to me
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void act(c.id, "status", { status: "WAITING_ON_CUSTOMER" })}
                >
                  Waiting on them
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void act(c.id, "status", { status: "RESOLVED" })}
                >
                  Resolve
                </Button>
              </div>
            </div>
          </article>
        ))
      )}

      {report && (
        <p className="text-xs text-muted">
          Checked {new Date(report.checkedAt).toLocaleString("en-ZA")}. Severity is assigned by the platform,
          not chosen by the reporter; safety reports are always critical.
        </p>
      )}
    </div>
  );
}
