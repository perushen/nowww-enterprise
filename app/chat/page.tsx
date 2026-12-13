"use client";

import { apiFetch } from "@/lib/store";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, MessageSquare } from "lucide-react";
import { buttonClassName } from "@/components/ui/button";
import { AppShell } from "@/components/site/app-shell";

/**
 * The inbox.
 *
 * Deterministic and authoritative: push is only a wake-up, so everything a
 * person has been sent is here whether the notification arrived or not.
 */

type Conversation = {
  id: string;
  bookingId: string;
  kind: string;
  status: string;
  closesAt: string | null;
  lastMessageAt: string | null;
  unread: number;
  muted: boolean;
  counterpart: { displayName: string; actorType: string; presence: string } | null;
  preview: { body: string; kind: string; mine: boolean } | null;
  booking: { id: string; type: string; status: string; fulfillment: string };
};

const ROLE_LABEL: Record<string, string> = {
  CUSTOMER: "Customer",
  DRIVER: "Admiral",
  MERCHANT: "Store",
};

function when(iso: string | null) {
  if (!iso) return "";
  const at = new Date(iso);
  const sameDay = at.toDateString() === new Date().toDateString();
  return sameDay
    ? at.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
}

export default function ChatInboxPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/chat", { cache: "no-store" });
    if (res.status === 401) { setSignedOut(true); return; }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load your messages");
    setConversations(data.conversations ?? []);
    setSignedOut(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        await load();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load your messages");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [load]);

  return (
    <AppShell>
    <main id="main-content" className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-28 pt-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Messages</h1>
        <p className="text-sm text-muted">
          Chats belong to an order. They open when there is someone to talk to and close after it finishes.
        </p>
      </header>

      {loading ? (
        <div className="flex justify-center py-12 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading your messages" />
        </div>
      ) : signedOut ? (
        <div className="card-surface space-y-3 p-6 text-center">
          <p className="text-sm text-muted">Sign in to read your messages.</p>
          <Link href="/auth/sign-in" className={buttonClassName({ size: "sm" })}>Sign in</Link>
        </div>
      ) : error ? (
        <p className="rounded-xl border border-danger/40 bg-danger/[0.06] p-4 text-sm text-danger" role="alert">{error}</p>
      ) : conversations.length === 0 ? (
        <div className="card-surface space-y-3 p-8 text-center">
          <MessageSquare className="mx-auto h-6 w-6 text-muted" aria-hidden="true" />
          <p className="font-semibold">No messages</p>
          <p className="text-sm text-muted">
            When a store is preparing your order or an Admiral is on the way, the chat appears here.
          </p>
          <Link href="/orders" className={buttonClassName({ variant: "outline", size: "sm" })}>Your orders</Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {conversations.map((row) => (
            <li key={row.id}>
              <Link
                href={`/chat/${row.id}`}
                className="flex items-start gap-3 rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4 hover:border-primary/30"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold">{row.counterpart?.displayName ?? "NOWWW"}</p>
                    {row.unread > 0 ? (
                      <span className="rounded-full bg-primary px-2 py-0.5 text-[0.65rem] font-bold text-primary-foreground">
                        {row.unread > 9 ? "9+" : row.unread}
                      </span>
                    ) : null}
                    {row.status === "CLOSED" ? (
                      <span className="rounded-full bg-foreground/10 px-2 py-0.5 text-[0.65rem] text-muted">Closed</span>
                    ) : null}
                  </div>
                  <p className="truncate text-xs text-muted">
                    {row.counterpart ? ROLE_LABEL[row.counterpart.actorType] ?? row.counterpart.actorType : ""}
                    {" · "}
                    {row.booking.type.toLowerCase()} · {row.booking.status.toLowerCase()}
                  </p>
                  <p className="mt-1.5 truncate text-sm text-muted">
                    {row.preview ? `${row.preview.mine ? "You: " : ""}${row.preview.body}` : "No messages yet"}
                  </p>
                </div>
                <span className="shrink-0 text-[0.65rem] text-muted">{when(row.lastMessageAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
    </AppShell>
  );
}
