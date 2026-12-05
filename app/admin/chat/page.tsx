"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

/**
 * Conversations, for an operator.
 *
 * Deliberately a list of threads and not a wall of messages. An operator needs to
 * know which conversations need attention; reading one is a separate act, and it
 * writes itself into that booking's audit trail before the messages come back.
 * The interface says so before you press the button, because the person reading
 * should know they are leaving a mark.
 */

type Participant = { actorType: string; displayName: string; blockedAt: string | null; leftAt: string | null; muted: boolean };

type Row = {
  id: string; bookingId: string; kind: string; status: string;
  closesAt: string | null; closedAt: string | null; closedReason: string | null;
  flaggedAt: string | null; lastMessageAt: string | null; createdAt: string;
  messages: number;
  booking: { id: string; type: string; status: string; paymentStatus: string; fulfillment: string } | null;
  participants: Participant[];
};

type Message = { id: string; senderType: string; kind: string; body: string; redacted: boolean; createdAt: string };

type Thread = {
  id: string; bookingId: string; kind: string; status: string;
  participants: (Participant & { joinedAt: string; lastReadAt: string | null })[];
  messages: Message[];
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export default function AdminChatPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<{ window: string; flagged: number; blocked: number; retentionDays: number; supportWindowMinutes: number } | null>(null);
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Thread | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch(`/api/admin/chat${flaggedOnly ? "?flagged=true" : ""}`, { cache: "no-store" });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || "Could not load conversations");
    setRows(payload.conversations ?? []);
    setSummary(payload.summary ?? null);
  }, [flaggedOnly]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (!cancelled) await load();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load conversations");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [load]);

  async function read(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/chat/${id}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not open that conversation");
      setOpen(payload.conversation as Thread);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open that conversation");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="flex justify-center py-16 text-muted"><Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" /></div>;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Conversations</h1>
        <p className="text-sm text-muted">
          {summary?.window ?? "Recent conversations"}
          {summary ? ` · ${summary.flagged} reported · ${summary.blocked} blocked` : ""}
        </p>
        {summary ? (
          <p className="text-xs text-muted">
            Chats stay open for {summary.supportWindowMinutes} minutes after an order finishes, and closed threads are
            deleted after {summary.retentionDays} days.
          </p>
        ) : null}
      </header>

      <div className="flex gap-2">
        <Button size="sm" variant={flaggedOnly ? "outline" : "default"} onClick={() => setFlaggedOnly(false)}>All</Button>
        <Button size="sm" variant={flaggedOnly ? "default" : "outline"} onClick={() => setFlaggedOnly(true)}>Reported</Button>
      </div>

      {error ? <p className="rounded-xl border border-danger/40 bg-danger/[0.06] p-4 text-sm text-danger" role="alert">{error}</p> : null}

      {rows.length === 0 ? (
        <div className="card-surface p-8 text-center text-muted">No conversations.</div>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {row.participants.map((p) => p.displayName).join(" ↔ ") || "Conversation"}
                </p>
                <div className="flex items-center gap-2">
                  {row.flaggedAt ? (
                    <span className="flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-1 text-xs text-danger">
                      <ShieldAlert className="h-3 w-3" /> Reported
                    </span>
                  ) : null}
                  <span className="rounded-full bg-foreground/10 px-2.5 py-1 text-xs text-muted">{row.status.toLowerCase()}</span>
                </div>
              </div>

              <p className="mt-1 text-sm text-muted">
                {row.kind.toLowerCase().replace(/_/g, " ")} · {row.messages} messages · last {when(row.lastMessageAt)}
                {row.booking ? ` · ${row.booking.type.toLowerCase()} ${row.booking.status.toLowerCase()}` : ""}
              </p>
              {row.closedReason ? <p className="mt-1 text-xs text-muted">Closed: {row.closedReason}</p> : null}
              {row.participants.some((p) => p.blockedAt) ? (
                <p className="mt-1 text-xs text-danger">Someone in this thread blocked it.</p>
              ) : null}

              <div className="mt-3 flex items-center gap-3">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void read(row.id)}>
                  Read thread
                </Button>
                <p className="text-xs text-muted">
                  Opening this records the read against order {row.bookingId.slice(0, 10)}… in the audit trail.
                </p>
              </div>

              {open?.id === row.id ? (
                <div className="mt-4 space-y-2 border-t border-foreground/10 pt-4">
                  <p className="text-xs text-muted">
                    Joined: {open.participants.map((p) => `${p.displayName} ${when(p.joinedAt)}`).join(" · ")}
                  </p>
                  <ol className="space-y-2">
                    {open.messages.map((message) => (
                      <li key={message.id} className="rounded-xl bg-background/40 p-3 text-sm">
                        <p className="text-xs text-muted">
                          {message.senderType.toLowerCase()} · {when(message.createdAt)}
                          {message.redacted ? " · contact details were removed" : ""}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap">{message.body}</p>
                      </li>
                    ))}
                  </ol>
                  <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Close</Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
