"use client";

import { apiFetch } from "@/lib/store";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Bell, BellOff, Loader2, Send, ShieldAlert } from "lucide-react";
import { Button, buttonClassName } from "@/components/ui/button";

/**
 * One conversation, built for a phone at a closed gate.
 *
 * The things that matter here are not pretty: the quick replies are reachable
 * with a thumb so nobody types while driving, the composer states plainly that
 * numbers and links are removed rather than silently eating them, and a closed
 * thread says what to do next instead of failing when you press send.
 */

type Message = {
  id: string;
  mine: boolean;
  senderType: string;
  kind: string;
  body: string;
  redacted: boolean;
  createdAt: string;
  readByThem?: boolean;
};

type Thread = {
  conversation: {
    id: string; bookingId: string; kind: string; status: string;
    closesAt: string | null; canPost: boolean; reason?: string; flagged: boolean;
  };
  me: { actorType: string; displayName: string; muted: boolean };
  counterpart: { displayName: string; actorType: string; presence: string; typing: boolean } | null;
  booking: { id: string; type: string; status: string; fulfillment: string };
  messages: Message[];
  nextBefore: string | null;
  hasMore: boolean;
  canned: { id: string; body: string }[];
  attachmentsEnabled: boolean;
  policy: string;
};

const PRESENCE: Record<string, string> = {
  now: "Active now",
  recent: "Active recently",
  away: "Not active",
};

const ROLE_LABEL: Record<string, string> = {
  CUSTOMER: "Customer",
  DRIVER: "General",
  MERCHANT: "Store",
  SYSTEM: "NOWWW",
  OPERATOR: "NOWWW support",
};

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" });

export function ChatThread({ conversationId }: { conversationId: string }) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [older, setOlder] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportSafety, setReportSafety] = useState(false);
  const [offline, setOffline] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const typedAt = useRef(0);
  const readUpTo = useRef<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch(`/api/chat/${conversationId}`, { cache: "no-store" });
    if (res.status === 401) { setSignedOut(true); return; }
    if (res.status === 404) { setMissing(true); return; }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load this chat");
    setThread(data as Thread);
    setSignedOut(false);
    setMissing(false);
    setOffline(false);
  }, [conversationId]);

  // Polling, not realtime. The inbox is the authority and push is only a
  // wake-up, so a missed notification never loses a message.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        await load();
      } catch (e) {
        if (!cancelled) {
          setOffline(true);
          setError(e instanceof Error ? e.message : "Could not load this chat");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 6000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [load]);

  const messages = useMemo(() => [...older, ...(thread?.messages ?? [])], [older, thread]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [thread?.messages.length]);

  // Marking as read is an explicit act, done once the newest message is on
  // screen — a background poll must not claim someone saw it.
  useEffect(() => {
    const newest = thread?.messages.at(-1);
    if (!newest || newest.mine || readUpTo.current === newest.id) return;
    readUpTo.current = newest.id;
    void apiFetch(`/api/chat/${conversationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read" }),
    }).then((res) => { if (!res.ok) throw new Error(); }).catch(() => {
      // Not marked, so let the next poll try again rather than believing it was.
      if (readUpTo.current === newest.id) readUpTo.current = null;
    });
  }, [conversationId, thread?.messages]);

  async function loadOlder() {
    if (!thread?.nextBefore) return;
    const res = await apiFetch(`/api/chat/${conversationId}?before=${encodeURIComponent(thread.nextBefore)}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) { setError(data.error || "Could not load earlier messages"); return; }
    setOlder((current) => [...(data.messages as Message[]), ...current]);
    setThread((current) => (current ? { ...current, nextBefore: data.nextBefore, hasMore: data.hasMore } : current));
  }

  async function post(payload: Record<string, unknown>) {
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/chat/${conversationId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send that message");
      if (data.notice) setNotice(data.notice as string);
      setDraft("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send that message");
    } finally {
      setSending(false);
    }
  }

  function onType(value: string) {
    setDraft(value);
    // Throttled hard: one call every few seconds, never one per keystroke.
    const now = Date.now();
    if (now - typedAt.current < 4000) return;
    typedAt.current = now;
    // Best effort: a missed "typing" is harmless, and not worth an error.
    void apiFetch(`/api/chat/${conversationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "typing" }),
    }).catch(() => {});
  }

  async function setMuted(muted: boolean) {
    await apiFetch(`/api/chat/${conversationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: muted ? "mute" : "unmute" }),
    });
    await load();
  }

  async function submitReport() {
    setSending(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/chat/${conversationId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: reportSafety ? "SAFETY" : "OTHER", reason: reportReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send that report");
      setReporting(false);
      setReportReason("");
      setNotice(`Report sent. Reference ${data.case?.reference ?? ""}. An operator will follow up in support.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send that report");
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-muted">
        <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading this chat" />
      </div>
    );
  }

  if (signedOut) {
    return (
      <div className="card-surface m-4 space-y-3 p-6 text-center">
        <p className="text-sm text-muted">Sign in to read your messages.</p>
        <Link href="/auth/sign-in" className={buttonClassName({ size: "sm" })}>Sign in</Link>
      </div>
    );
  }

  if (missing || !thread) {
    return (
      <div className="card-surface m-4 space-y-3 p-6 text-center">
        <p className="font-semibold">This chat is not available</p>
        <p className="text-sm text-muted">
          Chats belong to an order and close after it finishes. Support can still help you.
        </p>
        <div className="flex justify-center gap-2">
          <Link href="/chat" className={buttonClassName({ variant: "outline", size: "sm" })}>All messages</Link>
          <Link href="/support" className={buttonClassName({ size: "sm" })}>Support</Link>
        </div>
      </div>
    );
  }

  const { conversation, counterpart, canned } = thread;

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-2xl flex-col">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-foreground/10 bg-background/85 px-3 py-3 backdrop-blur">
        <Link href="/chat" aria-label="Back to messages" className="rounded-full p-2 hover:bg-foreground/[0.06]">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{counterpart?.displayName ?? "NOWWW"}</p>
          <p className="truncate text-xs text-muted">
            {counterpart ? ROLE_LABEL[counterpart.actorType] ?? counterpart.actorType : "Order"}
            {counterpart?.typing ? " · typing…" : counterpart ? ` · ${PRESENCE[counterpart.presence] ?? ""}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void setMuted(!thread.me.muted)}
          aria-label={thread.me.muted ? "Turn notifications on for this chat" : "Mute notifications for this chat"}
          className="rounded-full p-2 text-muted hover:bg-foreground/[0.06]"
        >
          {thread.me.muted ? <BellOff className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
        </button>
        <Link
          href={`/track/${conversation.bookingId}`}
          className="rounded-full px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10"
        >
          Order
        </Link>
      </header>

      {offline ? (
        <p className="mx-3 mt-3 rounded-xl border border-foreground/10 bg-foreground/[0.04] p-3 text-xs text-muted" role="status">
          Not connected. Showing the last messages loaded — new ones will appear when the connection returns.
        </p>
      ) : null}

      <div className="flex-1 space-y-2 px-3 py-4">
        {thread.hasMore ? (
          <div className="flex justify-center">
            <Button variant="ghost" size="sm" onClick={() => void loadOlder()}>Earlier messages</Button>
          </div>
        ) : null}

        {messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">No messages yet. Say hello.</p>
        ) : null}

        {messages.map((message) =>
          message.kind === "SYSTEM" ? (
            <p key={message.id} className="mx-auto max-w-[85%] py-2 text-center text-xs text-muted">
              {message.body}
            </p>
          ) : (
            <div key={message.id} className={message.mine ? "flex justify-end" : "flex justify-start"}>
              <div
                className={[
                  "max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm",
                  message.mine
                    ? "bg-primary text-primary-foreground rounded-br-md"
                    : "border border-foreground/10 bg-foreground/[0.05] rounded-bl-md",
                ].join(" ")}
              >
                <p className="whitespace-pre-wrap break-words">{message.body}</p>
                <p className={["mt-1 flex items-center gap-1.5 text-[0.65rem]", message.mine ? "text-primary-foreground/70" : "text-muted"].join(" ")}>
                  <span>{time(message.createdAt)}</span>
                  {message.mine && message.readByThem ? <span>· Read</span> : null}
                  {message.redacted ? <span>· edited</span> : null}
                </p>
              </div>
            </div>
          ),
        )}
        <div ref={endRef} />
      </div>

      {notice ? (
        <p className="mx-3 mb-2 rounded-xl border border-primary/30 bg-primary/[0.07] p-3 text-xs" role="status">{notice}</p>
      ) : null}
      {error ? (
        <p className="mx-3 mb-2 rounded-xl border border-danger/40 bg-danger/[0.06] p-3 text-xs text-danger" role="alert">{error}</p>
      ) : null}

      {conversation.canPost ? (
        <div className="sticky bottom-0 space-y-2 border-t border-foreground/10 bg-background/90 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur">
          {canned.length ? (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Quick replies">
              {canned.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={sending}
                  onClick={() => void post({ cannedId: item.id })}
                  className="shrink-0 rounded-full border border-foreground/12 bg-foreground/[0.04] px-3 py-1.5 text-xs whitespace-nowrap hover:border-primary/40 disabled:opacity-50"
                >
                  {item.body}
                </button>
              ))}
            </div>
          ) : null}

          <form
            className="flex items-end gap-2"
            onSubmit={(e) => { e.preventDefault(); if (draft.trim()) void post({ body: draft }); }}
          >
            <label className="sr-only" htmlFor="chat-draft">Message</label>
            <textarea
              id="chat-draft"
              value={draft}
              onChange={(e) => onType(e.target.value)}
              rows={1}
              placeholder="Message"
              className="min-h-11 flex-1 resize-none rounded-2xl border border-foreground/12 bg-background/60 px-3.5 py-2.5 text-sm outline-none focus:border-primary/40"
            />
            <Button type="submit" size="icon" disabled={sending || !draft.trim()} aria-label="Send">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>

          <p className="text-[0.65rem] leading-snug text-muted">{thread.policy}</p>
        </div>
      ) : (
        <div className="space-y-2 border-t border-foreground/10 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          <p className="rounded-xl border border-foreground/10 bg-foreground/[0.04] p-3 text-xs text-muted" role="status">
            {conversation.reason ?? "This chat is closed."}
          </p>
          <Link href="/support" className={buttonClassName({ variant: "outline", size: "sm", className: "w-full" })}>Open a support case</Link>
        </div>
      )}

      <div className="px-3 pb-6 pt-3">
        {reporting ? (
          <div className="card-surface space-y-3 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <ShieldAlert className="h-4 w-4 text-danger" /> Report this chat
            </p>
            <label className="sr-only" htmlFor="report-reason">What happened?</label>
            <textarea
              id="report-reason"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              rows={3}
              placeholder="Tell an operator what happened"
              className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
            />
            <label className="flex items-start gap-2 text-xs text-muted">
              <input type="checkbox" checked={reportSafety} onChange={(e) => setReportSafety(e.target.checked)} className="mt-0.5" />
              <span>This is about my safety or someone else&apos;s.</span>
            </label>
            {reportSafety ? (
              <p className="flex gap-2 rounded-xl border border-danger/40 bg-danger/[0.06] p-3 text-xs text-danger" role="alert">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  NOWWW is not an emergency service. If anyone is in immediate danger, call 10111 (police) or
                  10177 (ambulance) now.
                </span>
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button size="sm" disabled={sending || reportReason.trim().length < 10} onClick={() => void submitReport()}>
                Send report
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setReporting(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="text-xs text-muted underline decoration-dotted underline-offset-4"
          >
            Report a problem with this chat
          </button>
        )}
      </div>
    </div>
  );
}
