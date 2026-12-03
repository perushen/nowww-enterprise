"use client";

import { apiFetch, useSession } from "@/lib/store";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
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
  me: { actorType: string; displayName: string; muted: boolean; historyFrom?: string };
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
  const userId = useSession(state => state.userId);
  const subject = useRef<string | null | undefined>(isSupabaseConfigured() ? undefined : "local");
  const [authSubject, setAuthSubject] = useState<string | null | undefined>(() => isSupabaseConfigured() ? undefined : "local");
  const currentOwner = useCallback(() => JSON.stringify([useSession.getState().userId, subject.current]), []);
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let active = true; let revision = 0;
    const auth = createClient().auth;
    const update = (id: string | null) => { subject.current = id; setAuthSubject(id); };
    const subscription = auth.onAuthStateChange((_event, session) => { revision++; if (active) update(session?.user.id ?? null); });
    const initialRevision = revision;
    void auth.getSession().then(({ data }) => { if (active && revision === initialRevision) update(data.session?.user.id ?? null); })
      .catch(() => { if (active && revision === initialRevision) update(null); });
    return () => { active = false; subscription.data.subscription.unsubscribe(); };
  }, []);
  if (authSubject === undefined) return <div className="p-6 text-sm text-muted">Loading this chat…</div>;
  const owner = JSON.stringify([userId, authSubject]);
  return <ChatThreadAccount key={`${conversationId}:${owner}`} conversationId={conversationId} owner={owner} currentOwner={currentOwner} />;
}

function ChatThreadAccount({ conversationId, owner, currentOwner }: { conversationId: string; owner: string; currentOwner: () => string }) {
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

  const mounted = useRef(true);
  const reads = useRef<AbortController | null>(null);
  const requests = useRef(new Set<AbortController>());
  const posting = useRef(false);
  const historyFrom = useRef<string | undefined>(undefined);
  const pendingSend = useRef<{ fingerprint: string; clientMessageId: string } | null>(null);
  const current = useCallback(() => mounted.current && currentOwner() === owner, [currentOwner, owner]);
  const capture = useCallback(() => {
    const controller = new AbortController(); requests.current.add(controller);
    return { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]), current: () => current() && !controller.signal.aborted,
      done: () => requests.current.delete(controller) };
  }, [current]);

  const load = useCallback(async () => {
    if (!current() || document.visibilityState === "hidden") return;
    reads.current?.abort();
    const controller = new AbortController(); reads.current = controller;
    const valid = () => current() && !controller.signal.aborted;
    try {
      const res = await apiFetch(`/api/chat/${conversationId}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
      if (!valid()) return;
      if (res.status === 401 || res.status === 404) {
        setSignedOut(res.status === 401); setMissing(res.status === 404);
        setThread(null); setOlder([]); setDraft(""); pendingSend.current = null; return;
      }
      const data = await res.json() as Thread & { error?: string };
      if (!valid()) return;
      if (!res.ok) throw new Error(data.error || "Could not load this chat");
      const changedWindow = historyFrom.current !== undefined && historyFrom.current !== data.me.historyFrom;
      historyFrom.current = data.me.historyFrom;
      if (changedWindow) {
        setOlder([]); setDraft(""); pendingSend.current = null;
      }
      // Polls must not discard a message at the edge of the newest page or
      // reopen pagination after the reader already reached the beginning.
      setThread(previous => previous && !changedWindow ? {
        ...data,
        messages: [...new Map([...previous.messages, ...data.messages].map(message => [message.id, message])).values()]
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
        nextBefore: previous.nextBefore, hasMore: previous.hasMore,
      } : data);
      setSignedOut(false); setMissing(false); setOffline(false);
      if (!pendingSend.current) setError(null);
    } catch (error) {
      if (valid()) { setOffline(true); setError(error instanceof Error ? error.message : "Could not load this chat"); }
    } finally { if (valid()) setLoading(false); }
  }, [conversationId, current]);

  useEffect(() => {
    mounted.current = true;
    void Promise.resolve().then(load);
    const timer = setInterval(() => { if (!posting.current) void load(); }, 6000);
    const refresh = () => { if (!posting.current) void load(); };
    window.addEventListener("online", refresh); document.addEventListener("visibilitychange", refresh);
    const controllers = requests.current;
    return () => {
      mounted.current = false; clearInterval(timer); reads.current?.abort();
      controllers.forEach(controller => controller.abort()); controllers.clear();
      window.removeEventListener("online", refresh); document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const messages = useMemo(() => [...new Map([...older, ...(thread?.messages ?? [])].map(message => [message.id, message])).values()], [older, thread]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [thread?.messages.length]);

  useEffect(() => {
    const newest = thread?.messages.at(-1);
    if (!current() || offline || document.visibilityState === "hidden" || !newest || newest.mine || readUpTo.current === newest.id) return;
    const scope = capture(); readUpTo.current = newest.id;
    void apiFetch(`/api/chat/${conversationId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, signal: scope.signal,
      body: JSON.stringify({ action: "read" }),
    }).then(res => { if (!res.ok) throw new Error(); }).catch(() => {
      if (scope.current() && readUpTo.current === newest.id) readUpTo.current = null;
    }).finally(scope.done);
  }, [conversationId, thread?.messages, capture, current, offline]);

  async function loadOlder() {
    if (!current() || offline || !thread?.nextBefore) return;
    const scope = capture();
    try {
      const res = await apiFetch(`/api/chat/${conversationId}?before=${encodeURIComponent(thread.nextBefore)}`, { cache: "no-store", signal: scope.signal });
      const data = await res.json();
      if (!scope.current()) return;
      if (!res.ok) throw new Error(data.error || "Could not load earlier messages");
      setOlder(previous => [...new Map([...(data.messages as Message[]), ...previous].map(message => [message.id, message])).values()]);
      setThread(previous => previous ? { ...previous, nextBefore: data.nextBefore, hasMore: data.hasMore } : previous);
    } catch (error) { if (scope.current()) setError(error instanceof Error ? error.message : "Could not load earlier messages"); }
    finally { scope.done(); }
  }

  async function post(payload: { body?: string; cannedId?: string }) {
    if (!current() || offline || posting.current) return;
    posting.current = true; reads.current?.abort();
    const scope = capture();
    const fingerprint = JSON.stringify(payload);
    const pending = pendingSend.current?.fingerprint === fingerprint ? pendingSend.current : { fingerprint, clientMessageId: crypto.randomUUID() };
    pendingSend.current = pending;
    setSending(true); setError(null); setNotice(null);
    try {
      const res = await apiFetch(`/api/chat/${conversationId}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: scope.signal,
        body: JSON.stringify({ ...payload, clientMessageId: pending.clientMessageId }),
      });
      const data = await res.json();
      if (!scope.current()) return;
      if (!res.ok) throw new Error(data.error || "Could not send that message");
      pendingSend.current = null;
      if (data.notice) setNotice(data.notice as string);
      if (typeof payload.body === "string") {
        setDraft(previous => previous === payload.body ? "" : previous);
      }
    } catch (error) { if (scope.current()) setError(error instanceof Error ? error.message : "Could not send that message"); }
    finally {
      scope.done();
      if (current()) { posting.current = false; setSending(false); await load(); }
    }
  }

  function onType(value: string) {
    if (!current()) return;
    setDraft(value);
    // Throttled hard: one call every few seconds, never one per keystroke.
    const now = Date.now();
    if (now - typedAt.current < 4000) return;
    typedAt.current = now;
    const scope = capture();
    // Best effort: a missed "typing" is harmless, and not worth an error.
    void apiFetch(`/api/chat/${conversationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      signal: scope.signal,
      body: JSON.stringify({ action: "typing" }),
    }).catch(() => {}).finally(scope.done);
  }

  async function setMuted(muted: boolean) {
    if (!current() || offline) return;
    const scope = capture();
    try {
      const response = await apiFetch(`/api/chat/${conversationId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, signal: scope.signal,
        body: JSON.stringify({ action: muted ? "mute" : "unmute" }),
      });
      if (!response.ok) throw new Error("Could not update chat notifications");
      if (scope.current()) await load();
    } catch (error) { if (scope.current()) setError(error instanceof Error ? error.message : "Could not update chat notifications"); }
    finally { scope.done(); }
  }

  async function submitReport() {
    if (!current() || offline) return;
    const scope = capture();
    setSending(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/chat/${conversationId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: scope.signal,
        body: JSON.stringify({ category: reportSafety ? "SAFETY" : "OTHER", reason: reportReason }),
      });
      const data = await res.json();
      if (!scope.current()) return;
      if (!res.ok) throw new Error(data.error || "Could not send that report");
      setReporting(false);
      setReportReason("");
      setNotice(`Report sent. Reference ${data.case?.reference ?? ""}. An operator will follow up in support.`);
      await load();
    } catch (e) {
      if (scope.current()) setError(e instanceof Error ? e.message : "Could not send that report");
    } finally {
      scope.done(); if (current()) setSending(false);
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
                  disabled={sending || offline}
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
            <Button type="submit" size="icon" disabled={sending || offline || !draft.trim()} aria-label="Send">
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
