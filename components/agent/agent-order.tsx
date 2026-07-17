"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Loader2, MapPin, Send, Sparkles } from "lucide-react";
import { Logo } from "@/components/site/logo";
import { cn } from "@/lib/utils";
import { NOAH } from "@/lib/noah";

type ChatMessage = {
  role: "user" | "agent";
  content: string;
  bookingId?: string | null;
  bookingIds?: string[];
};

const suggestions = [
  "Skincare and makeup restock",
  "Craft gin and ice for a party",
  "Legal cannabis essentials tonight",
  "Sushi for two and a bottle of wine",
  "Ride to King Shaka Airport",
  "Beauty favourites and fragrance",
];

export function AgentOrder() {
  const reduce = useReducedMotion();
  const bottomRef = useRef<HTMLDivElement>(null);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "agent",
      content: NOAH.greeting("Durban"),
    },
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function sendMessage(text?: string) {
    const value = (text ?? input).trim();
    if (!value || loading) return;

    setError(null);
    setMessages((prev) => [...prev, { role: "user", content: value }]);
    setInput("");
    setLoading(true);

    try {
      const history = [...messages, { role: "user", content: value }].map(
        (m) => ({
          role: m.role,
          content: m.content,
        }),
      );

      const res = await fetch("/api/agent/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: value,
          location: { lat: -29.8587, lng: 31.0218, city: "Durban" },
          history,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Noah could not complete that");

      setMessages((prev) => [
        ...prev,
        {
          role: "agent",
          content: data.reply || "All set.",
          bookingId: data.bookingId,
          bookingIds: data.bookingIds,
        },
      ]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Something went wrong";
      setError(msg);
      setMessages((prev) => [
        ...prev,
        {
          role: "agent",
          content: NOAH.error,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)]">
      <header className="glass fixed top-0 z-40 w-full border-b border-white/10">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:h-20 sm:px-6">
          <Logo height={30} />
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary ring-1 ring-primary/25">
              N
            </span>
            <div className="hidden text-left sm:block">
              <p className="text-sm font-semibold leading-none text-white">
                {NOAH.name}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500">{NOAH.role}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1 text-xs text-white/45 sm:inline-flex">
              <MapPin className="h-3.5 w-3.5 text-primary" />
              Durban
            </span>
            <Link
              href="/orders"
              className="text-sm font-medium text-white/70 transition hover:text-primary"
            >
              Orders
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 pb-8 pt-24 sm:px-6 sm:pt-28">
        <div className="mb-6 text-center sm:mb-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/12 text-lg font-bold text-primary ring-1 ring-primary/25">
            N
          </div>
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-primary sm:text-[11px]">
            Personal concierge
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Talk to {NOAH.name}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-white/55 sm:text-base">
            {NOAH.fullTitle} - {NOAH.tagline}
          </p>
        </div>

        <div className="glass flex h-[min(70vh,640px)] flex-col rounded-3xl p-4 sm:p-6 md:p-8">
          <div className="mb-3 flex items-center gap-2 border-b border-white/10 pb-3">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-50" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
            </span>
            <p className="text-xs font-medium text-zinc-400">
              {NOAH.name} is online · nowww concierge
            </p>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto pr-1 sm:space-y-5 sm:pr-2">
            {messages.map((m, i) => (
              <motion.div
                key={`${i}-${m.role}`}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
                className={cn(
                  "flex gap-2",
                  m.role === "user" ? "justify-end" : "justify-start",
                )}
              >
                {m.role === "agent" && (
                  <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                    N
                  </span>
                )}
                <div
                  className={cn(
                    "max-w-[88%] whitespace-pre-wrap rounded-3xl px-4 py-3 text-sm leading-relaxed sm:max-w-[80%] sm:px-6 sm:py-4 sm:text-base",
                    m.role === "user"
                      ? "bg-white font-medium text-black"
                      : "border border-[var(--border)] bg-white/[0.04] text-white/90",
                  )}
                >
                  {m.content}
                  {m.bookingId && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
                      <Link
                        href="/orders"
                        className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-3 py-1 text-xs font-semibold text-primary"
                      >
                        View orders
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                      <Link
                        href={`/track/${m.bookingId}`}
                        className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-white/70"
                      >
                        Track latest
                      </Link>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 pl-10 text-sm text-primary">
                <Loader2 className="h-4 w-4 animate-spin" />
                {NOAH.thinking}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {messages.length <= 1 && (
            <div className="flex gap-2 overflow-x-auto pb-3 pt-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void sendMessage(s)}
                  className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-left text-xs text-white/70 transition hover:border-primary/40 hover:text-white"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p className="pb-2 text-center text-xs text-red-400">{error}</p>
          )}

          <div className="flex gap-2 border-t border-white/10 pt-4 sm:gap-3 sm:pt-6">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Message Noah… (e.g. sushi + ride home)"
              className="flex-1 rounded-2xl border border-white/20 bg-black px-4 py-3 text-base outline-none transition placeholder:text-white/30 focus:border-primary sm:px-6 sm:py-4 sm:text-lg"
              disabled={loading}
              aria-label="Message Noah"
            />
            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={loading || !input.trim()}
              className="btn-primary inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 disabled:opacity-50 sm:px-8 sm:py-4"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <>
                  <span className="hidden sm:inline">Send</span>
                  <Send className="h-5 w-5 sm:hidden" />
                </>
              )}
            </button>
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-white/35">
          <Sparkles className="mr-1 inline h-3 w-3 text-primary" />
          Noah arranges multi-service bookings. Liquor and cannabis need 18+ ID
          on delivery.{" "}
          <Link href="/order" className="text-white/55 hover:text-primary">
            Manual order form
          </Link>
        </p>
      </div>
    </div>
  );
}
