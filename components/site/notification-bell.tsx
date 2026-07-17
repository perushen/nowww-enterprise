"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { useSession, apiFetch } from "@/lib/store";
import { cn, formatRelative } from "@/lib/utils";

type Notif = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
  data?: { bookingId?: string } | null;
};

export function NotificationBell({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const signedIn = Boolean(session.userId);

  const load = useCallback(async () => {
    if (!signedIn) return;
    try {
      const res = await apiFetch("/api/notifications?take=20");
      if (!res.ok) return;
      const data = await res.json();
      const list: Notif[] = data.notifications || [];
      setItems(list);
      setUnread(data.unreadCount ?? list.filter((n) => !n.read).length);
      // Browser / in-app toast popups are handled solely by LiveToasts
    } catch {
      /* quiet */
    }
  }, [signedIn]);

  useEffect(() => {
    void load();
    if (!signedIn) return;
    const t = setInterval(() => void load(), 3500);
    return () => clearInterval(t);
  }, [load, signedIn]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  async function requestPush() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission === "default") {
      await Notification.requestPermission();
    }
  }

  async function markAllRead() {
    setLoading(true);
    try {
      await apiFetch("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ all: true }),
      });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnread(0);
    } finally {
      setLoading(false);
    }
  }

  async function markOne(id: string) {
    await apiFetch("/api/notifications", {
      method: "PATCH",
      body: JSON.stringify({ id }),
    });
    setItems((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
    );
    setUnread((u) => Math.max(0, u - 1));
  }

  if (!signedIn) return null;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          void requestPush();
        }}
        className={cn(
          "relative flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/30 text-zinc-300 transition hover:border-white/20 hover:text-white",
          compact && "h-8 w-8",
        )}
        aria-label="Notifications"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-black">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(100vw-2rem,22rem)] overflow-hidden rounded-2xl border border-white/10 bg-zinc-950/95 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
            <p className="text-sm font-semibold">Alerts</p>
            <button
              type="button"
              disabled={loading || unread === 0}
              onClick={() => void markAllRead()}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 transition hover:text-primary disabled:opacity-40"
            >
              {loading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <CheckCheck className="h-3 w-3" />
              )}
              Mark all read
            </button>
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {items.length === 0 ? (
              <li className="px-4 py-8 text-center text-sm text-zinc-500">
                No alerts yet
              </li>
            ) : (
              items.map((n) => {
                const data =
                  n.data && typeof n.data === "object"
                    ? (n.data as {
                        bookingId?: string;
                        href?: string;
                        audience?: string;
                      })
                    : {};
                const bookingId = data.bookingId || "";
                const role = session.role;
                let href =
                  data.href ||
                  (bookingId ? `/track/${bookingId}` : "");
                if (!href) {
                  if (role === "DRIVER") href = "/driver";
                  else if (role === "VENDOR") href = "/merchant";
                  else href = "/orders";
                }
                // Role-aware deep links
                if (
                  n.type === "JOB_REQUEST" ||
                  n.type === "JOB_ACCEPTED" ||
                  n.type === "JOB_PAID" ||
                  n.type === "JOB_CANCELLED" ||
                  n.type === "JOB_COMPLETED"
                ) {
                  href = "/driver";
                } else if (
                  n.type === "ORDER_PLACED" ||
                  n.type === "ORDER_PAID" ||
                  n.type.startsWith("MERCHANT_")
                ) {
                  href = "/merchant";
                }

                const inner = (
                  <div className="min-w-0">
                    <p
                      className={cn(
                        "text-sm font-medium",
                        n.read ? "text-zinc-400" : "text-white",
                      )}
                    >
                      {n.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-zinc-500">
                      {n.body}
                    </p>
                    <p className="mt-1 text-[10px] text-zinc-600">
                      {formatRelative(n.createdAt)} · live
                    </p>
                  </div>
                );
                return (
                  <li
                    key={n.id}
                    className={cn(
                      "border-b border-white/5 px-3 py-2.5 transition hover:bg-white/5",
                      !n.read && "bg-primary/5",
                    )}
                  >
                    <Link
                      href={href}
                      onClick={() => {
                        void markOne(n.id);
                        setOpen(false);
                      }}
                      className="block"
                    >
                      {inner}
                    </Link>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
