"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, BellOff, Flag, Loader2, Lock, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/store";
import { formatRelative } from "@/lib/utils";

/**
 * The conversation attached to a booking.
 *
 * Used by all three portals. Which channels appear is decided by the server,
 * not by the caller: a General asking for this booking is told about their own
 * conversation and nothing else, so the same component is safe in every portal.
 *
 * It polls rather than holding a socket. A conversation at a gate is a handful
 * of messages over a few minutes, and polling keeps working through the tunnel
 * between two suburbs where a socket would have dropped.
 */

type Channel = {
  channel: "CUSTOMER_DRIVER" | "CUSTOMER_MERCHANT";
  conversationId: string | null;
  counterpartName: string;
  counterpartLabel: string;
  tabLabel: string;
  status: "OPEN" | "CLOSED";
  canSend: boolean;
  reason: string | null;
  unread: number;
  lastMessageAt: string | null;
  muted: boolean;
  reported: boolean;
};

const REASONS: Array<{ value: string; label: string }> = [
  { value: "SAFETY", label: "I feel unsafe" },
  { value: "HARASSMENT", label: "Abusive or threatening" },
  { value: "CONTACT_DETAILS", label: "Pushing me off nowww" },
  { value: "SPAM", label: "Unwanted messages" },
  { value: "OTHER", label: "Something else" },
];

type Message = {
  id: string;
  authorType: string;
  mine: boolean;
  body: string;
  redacted: boolean;
  createdAt: string;
  readAt: string | null;
};

const POLL_MS = 6000;

export function BookingChat({ bookingId, title }: { bookingId: string; title?: string }) {
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [active, setActive] = useState<Channel["channel"] | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [reporting, setReporting] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const current = channels?.find((entry) => entry.channel === active) ?? null;

  const loadChannels = useCallback(async () => {
    try {
      const response = await apiFetch(`/api/chat?bookingId=${encodeURIComponent(bookingId)}`);
      if (response.status === 404) { setChannels([]); return; }
      if (!response.ok) return;
      const data = await response.json();
      setOffline(false);
      setChannels(data.channels ?? []);
      setActive((previous) => previous ?? data.channels?.[data.channels.length - 1]?.channel ?? null);
    } catch {
      // A dropped connection is not an error worth shouting about; the next
      // poll will quietly recover it.
      setOffline(true);
    }
  }, [bookingId]);

  const loadMessages = useCallback(async (conversationId: string | null) => {
    if (!conversationId) { setMessages([]); return; }
    try {
      const response = await apiFetch(`/api/chat/messages?conversationId=${encodeURIComponent(conversationId)}`);
      if (!response.ok) return;
      const data = await response.json();
      setOffline(false);
      setMessages(data.messages ?? []);
    } catch {
      setOffline(true);
    }
  }, []);

  // Fetching is deferred out of the effect body rather than called from it, so
  // the first state update does not land during the render that scheduled it.
  const conversationId = current?.conversationId ?? null;

  useEffect(() => {
    const initial = setTimeout(() => { void loadChannels(); }, 0);
    const timer = setInterval(() => {
      void loadChannels();
      void loadMessages(conversationId);
    }, POLL_MS);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [loadChannels, loadMessages, conversationId]);

  useEffect(() => {
    const load = setTimeout(() => { void loadMessages(conversationId); }, 0);
    return () => clearTimeout(load);
  }, [loadMessages, conversationId]);

  // Mark read only while the thread is actually on screen and the reader is at
  // the bottom of it. Marking read for a thread nobody is looking at would make
  // the unread count a lie.
  const unread = current?.unread ?? 0;
  useEffect(() => {
    if (!conversationId || !unread) return;
    void apiFetch("/api/chat/messages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId }),
    }).catch(() => {});
  }, [conversationId, unread]);

  // Follow a new message only if the reader had not scrolled up to re-read
  // something. Yanking the view away mid-sentence is worse than a missed line.
  useEffect(() => {
    if (atBottom.current && scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [messages]);

  async function send() {
    const body = draft.trim();
    if (!body || !current || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const response = await apiFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, channel: current.channel, body }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Your message was not sent.");
      setDraft("");
      setNotice(data.notice ?? null);
      atBottom.current = true;
      await loadChannels();
      await loadMessages(data.conversationId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your message was not sent.");
    } finally {
      setSending(false);
    }
  }

  async function file(reason: string) {
    if (!current) return;
    setReporting(false);
    setError(null);
    try {
      const response = await apiFetch("/api/chat/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, channel: current.channel, reason }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The report was not sent.");
      setNotice(`${data.message} ${data.notice}`);
      await loadChannels();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The report was not sent.");
    }
  }

  async function toggleMute() {
    if (!current) return;
    try {
      await apiFetch("/api/chat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, channel: current.channel, muted: !current.muted }),
      });
      await loadChannels();
    } catch {
      setError("That did not save. Try again.");
    }
  }

  if (channels === null) {
    return (
      <div className="chat-panel chat-panel-quiet">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        <span>Loading messages</span>
      </div>
    );
  }

  // Nothing to talk to yet, or nothing this person may see. Say nothing rather
  // than showing an empty box that implies someone is ignoring them.
  if (!channels.length || !current) return null;

  return (
    <section className="chat-panel" aria-label={title ?? "Messages"}>
      <header className="chat-head">
        <div>
          <p className="chat-who">{current.counterpartName}</p>
          <p className="chat-sub">
            {current.counterpartLabel}
            {offline ? " · Reconnecting" : ""}
          </p>
        </div>
        <div className="chat-actions">
          <button
            type="button"
            className={"chat-icon" + (current.muted ? " is-on" : "")}
            onClick={() => void toggleMute()}
            aria-pressed={current.muted}
            title={current.muted ? "Turn alerts back on" : "Stop alerts from this conversation"}
          >
            <BellOff className="h-4 w-4" aria-hidden />
            <span className="sr-only">
              {current.muted ? "Turn alerts back on" : "Stop alerts from this conversation"}
            </span>
          </button>
          {!current.reported && (
            <button
              type="button"
              className="chat-icon"
              onClick={() => setReporting((open) => !open)}
              aria-expanded={reporting}
              title="Report this conversation"
            >
              <Flag className="h-4 w-4" aria-hidden />
              <span className="sr-only">Report this conversation</span>
            </button>
          )}
        </div>
        {channels.length > 1 && (
          <div className="chat-tabs" role="tablist" aria-label="Conversations">
            {channels.map((entry) => (
              <button
                key={entry.channel}
                role="tab"
                type="button"
                aria-selected={entry.channel === active}
                onClick={() => setActive(entry.channel)}
              >
                {entry.tabLabel}
                {entry.unread > 0 && <span className="chat-dot" aria-label={`${entry.unread} unread`} />}
              </button>
            ))}
          </div>
        )}
      </header>

      {reporting && (
        <div className="chat-report" role="group" aria-label="Report this conversation">
          <p>What is happening? An operator will read the conversation.</p>
          {REASONS.map((reason) => (
            <button key={reason.value} type="button" onClick={() => void file(reason.value)}>
              {reason.label}
            </button>
          ))}
          <button type="button" className="is-quiet" onClick={() => setReporting(false)}>
            Cancel
          </button>
        </div>
      )}

      <div
        className="chat-scroll"
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        role="log"
        aria-live="polite"
        aria-label="Messages"
        tabIndex={0}
      >
        {messages.length === 0 ? (
          <p className="chat-empty">
            No messages yet. Anything you send stays in nowww, so neither of you has to
            share a phone number.
          </p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className={"chat-bubble" + (message.mine ? " is-mine" : "")}>
              <p>{message.body}</p>
              <span className="chat-meta">
                {formatRelative(message.createdAt)}
                {message.mine && message.readAt ? " · Read" : ""}
                {message.redacted ? " · Contact details removed" : ""}
              </span>
            </div>
          ))
        )}
      </div>

      {current.muted && !notice && (
        <p className="chat-notice" role="status">
          <BellOff className="h-3.5 w-3.5" aria-hidden /> Alerts are off for this conversation. Messages still arrive here.
        </p>
      )}
      {notice && <p className="chat-notice" role="status"><ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {notice}</p>}
      {error && <p className="chat-notice is-error" role="alert">{error}</p>}

      {current.canSend ? (
        <form
          className="chat-composer"
          onSubmit={(event) => { event.preventDefault(); void send(); }}
        >
          <label htmlFor={`chat-${current.channel}`} className="sr-only">
            Message {current.counterpartName}
          </label>
          <textarea
            id={`chat-${current.channel}`}
            rows={1}
            value={draft}
            maxLength={1000}
            placeholder="Message"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
            }}
          />
          <button type="submit" disabled={sending || !draft.trim()} aria-label="Send message">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}
          </button>
        </form>
      ) : (
        <p className="chat-closed">
          <Lock className="h-3.5 w-3.5" aria-hidden />
          {current.reason ?? "This conversation is closed."}
        </p>
      )}
    </section>
  );
}
