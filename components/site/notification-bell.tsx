"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { useSession, apiFetch } from "@/lib/store";
import { enableBrowserPush } from "@/lib/push/browser";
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

/**
 * Where tapping a notification goes.
 *
 * Merchant and General types are sent to their own portals whatever the row
 * says, because those rows were written before `href` was reliable. An operator
 * notification is the exception: notifyOperators writes an /admin path, and
 * MERCHANT_OVERDUE to an operator sent them to /merchant -- a portal they have
 * no store in -- instead of Live ops.
 */
export function notificationHref(
  n: { type: string; data?: unknown },
  role: string | null | undefined,
): string {
  const data =
    n.data && typeof n.data === "object"
      ? (n.data as { bookingId?: string; href?: string })
      : {};
  if (typeof data.href === "string" && data.href.startsWith("/admin")) return data.href;
  const bookingId = data.bookingId || "";
  let href = data.href || (bookingId ? `/track/${bookingId}` : "");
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
  } else if (n.type === "ORDER_PLACED" || n.type === "ORDER_PAID") {
    href = "/merchant";
  } else if (n.type.startsWith("MERCHANT_")) {
    // MERCHANT_* names what a store did ("preparing", "ready", "late"), and
    // the customer is told too. Only the store goes to its console; a
    // customer follows the notification's own link to their order, where
    // they used to be sent to /merchant.
    href = role === "VENDOR" || !data.href ? "/merchant" : data.href;
  }
  return href;
}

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
  const [pushStatus, setPushStatus] = useState("");
  const [pushBusy, setPushBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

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
    const initial = setTimeout(() => void load(), 0);
    if (!signedIn) return () => clearTimeout(initial);
    const t = setInterval(() => void load(), 3500);
    return () => { clearTimeout(initial); clearInterval(t); };
  }, [load, signedIn]);

  useEffect(() => {
    function onDoc(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    if (open) {
      document.addEventListener("pointerdown", onDoc);
      document.addEventListener("keydown", onKey);
    }
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function requestPush() {
    setPushBusy(true);
    try { setPushStatus(await enableBrowserPush(apiFetch)); }
    catch (error) { setPushStatus(error instanceof Error ? error.message : "Push setup failed. In-app alerts remain available."); }
    finally { setPushBusy(false); }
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
        ref={triggerRef}
        type="button"
        onClick={() => {
          setOpen((o) => !o);

        }}
        className={cn(
          "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-foreground/10 bg-background/30 text-muted transition hover:border-foreground/20 hover:text-foreground",
          compact && "notification-trigger-compact",
        )}
        aria-label="Notifications"
        aria-expanded={open}
        aria-controls={panelId}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div id={panelId} role="region" aria-label="Alerts" className="absolute right-0 z-50 mt-2 w-[min(100vw-2rem,22rem)] overflow-hidden rounded-2xl border border-foreground/10 bg-surface-elevated shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-foreground/10 px-3 py-2.5">
            <p className="text-sm font-semibold">Alerts</p>
            <button
              type="button"
              disabled={loading || unread === 0}
              onClick={() => void markAllRead()}
              className="inline-flex min-h-11 items-center gap-1 px-2 text-[11px] text-muted transition hover:text-primary disabled:opacity-40"
            >
              {loading ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="h-3 w-3" aria-hidden="true" />
              )}
              Mark all read
            </button>
          </div>
          <div className="border-b border-foreground/10 px-3 py-3">
            <button type="button" disabled={pushBusy} onClick={() => void requestPush()} className="min-h-11 text-left text-sm text-primary disabled:opacity-50">{pushBusy ? "Enabling notifications…" : "Enable push on this device"}</button>
            {pushStatus && <p role="status" className="mt-2 text-xs text-muted">{pushStatus}</p>}
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {items.length === 0 ? (
              <li className="px-4 py-8 text-center text-sm text-muted">
                No alerts yet
              </li>
            ) : (
              items.map((n) => {
                const href = notificationHref(n, session.role);

                const inner = (
                  <div className="min-w-0">
                    <p
                      className={cn(
                        "text-sm font-medium",
                        n.read ? "text-muted" : "text-foreground",
                      )}
                    >
                      {n.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted">
                      {n.body}
                    </p>
                    <p className="mt-1 text-[10px] text-muted">
                      {formatRelative(n.createdAt)} · live
                    </p>
                  </div>
                );
                return (
                  <li
                    key={n.id}
                    className={cn(
                      "border-b border-foreground/5 px-3 py-2.5 transition hover:bg-foreground/5",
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
