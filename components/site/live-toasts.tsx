"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { useSession, apiFetch } from "@/lib/store";

type Toast = {
  id: string;
  title: string;
  body: string;
  href?: string;
};

/**
 * Live toast strip - polls notifications and surfaces new ones instantly
 * for customers, Generals, and merchants.
 */
export function LiveToasts() {
  const session = useSession();
  const seen = useRef<Set<string>>(new Set());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const primed = useRef(false);

  const signedIn = Boolean(session.userId);

  const pushToast = useCallback((t: Toast) => {
    setToasts((prev) => [t, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== t.id));
    }, 8000);
  }, []);

  const poll = useCallback(async () => {
    if (!signedIn) return;
    try {
      const res = await apiFetch("/api/notifications?take=8&unread=1");
      if (!res.ok) return;
      const data = await res.json();
      const list = (data.notifications || []) as Array<{
        id: string;
        title: string;
        body: string;
        read: boolean;
        data?: { href?: string; bookingId?: string } | null;
      }>;

      // First poll only primes seen set (avoid toast storm on load)
      if (!primed.current) {
        for (const n of list) seen.current.add(n.id);
        primed.current = true;
        return;
      }

      for (const n of list) {
        if (seen.current.has(n.id) || n.read) continue;
        seen.current.add(n.id);
        const href =
          (n.data && typeof n.data === "object" && n.data.href) ||
          (n.data?.bookingId ? `/track/${n.data.bookingId}` : undefined);
        pushToast({
          id: n.id,
          title: n.title,
          body: n.body,
          href,
        });

        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          try {
            new Notification(n.title, {
              body: n.body,
              tag: n.id,
              icon: "/nowww-icon.png",
            });
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* quiet */
    }
  }, [signedIn, pushToast]);

  useEffect(() => {
    primed.current = false;
    seen.current = new Set();
    const initial = setTimeout(() => void poll(), 0);
    if (!signedIn) return () => clearTimeout(initial);
    const t = setInterval(() => void poll(), 3500);
    return () => { clearTimeout(initial); clearInterval(t); };
  }, [poll, signedIn]);

  if (!toasts.length) return null;

  return (
    <div className="pointer-events-none fixed bottom-24 right-3 z-[60] flex w-[min(100vw-1.5rem,22rem)] flex-col gap-2 md:bottom-6 md:right-6">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto animate-in fade-in slide-in-from-right-4 rounded-2xl border border-primary/25 bg-surface-elevated p-3 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {t.href ? (
                <Link href={t.href} className="block" onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))}>
                  <p className="text-sm font-semibold text-foreground">{t.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted">
                    {t.body}
                  </p>
                </Link>
              ) : (
                <>
                  <p className="text-sm font-semibold text-foreground">{t.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted">
                    {t.body}
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              className="rounded-full p-1 text-muted hover:bg-foreground/10 hover:text-foreground"
              onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))}
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1.5 text-[10px] font-medium text-primary">Live · nowww</p>
        </div>
      ))}
    </div>
  );
}
