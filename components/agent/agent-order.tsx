"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Loader2, MapPin, Send } from "lucide-react";
import { Logo } from "@/components/site/logo";
import { cn } from "@/lib/utils";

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
  "Sushi for two + a bottle of wine",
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
      content:
        "Hi! I am your nowww agent in Durban. Ask for rides, food, fashion, beauty, pharma, liquor, hotels - one message is enough.",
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
      if (!res.ok) throw new Error(data.error || "Agent failed");

      setMessages((prev) => [
        ...prev,
        {
          role: "agent",
          content: data.reply || "Done.",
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
          content:
            "I hit a snag processing that. Try again in a moment, or open Order to book manually.",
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
          <div className="flex items-center gap-2 text-xs text-white/50 sm:text-sm">
            <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
            Durban
          </div>
          <Link
            href="/orders"
            className="text-sm font-medium text-white/70 transition hover:text-[var(--accent)]"
          >
            Orders
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 pb-8 pt-24 sm:px-6 sm:pt-28">
        <div className="mb-6 text-center sm:mb-8">
          <p className="mb-2 text-[10px] font-medium tracking-[0.28em] text-[var(--accent)] sm:text-xs">
            AGENTIC ORDERING
          </p>
          <h1 className="text-3xl font-black tracking-[-0.04em] sm:text-4xl">
            Talk to the agent
          </h1>
          <p className="mt-2 text-sm text-white/55 sm:text-base">
            One message. Multi-service bookings powered by Grok.
          </p>
        </div>

        <div className="glass flex h-[min(70vh,640px)] flex-col rounded-3xl p-4 sm:p-6 md:p-8">
          <div className="flex-1 space-y-4 overflow-y-auto pr-1 sm:space-y-5 sm:pr-2">
            {messages.map((m, i) => (
              <motion.div
                key={`${i}-${m.role}`}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
                className={cn(
                  "flex",
                  m.role === "user" ? "justify-end" : "justify-start",
                )}
              >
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
                        href={`/orders`}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)]/15 px-3 py-1 text-xs font-semibold text-[var(--accent)]"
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
              <div className="flex items-center gap-2 text-sm text-[var(--accent)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Agent is thinking…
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
                  className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-left text-xs text-white/70 transition hover:border-[var(--accent)]/40 hover:text-white"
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
              placeholder="Order anything… (e.g. sushi + ride + hotel)"
              className="flex-1 rounded-2xl border border-white/20 bg-black px-4 py-3 text-base outline-none transition placeholder:text-white/30 focus:border-[var(--accent)] sm:px-6 sm:py-4 sm:text-lg"
              disabled={loading}
              aria-label="Message the agent"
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
          Liquor and cannabis require 18+ ID on delivery.{" "}
          <Link href="/order" className="text-white/55 hover:text-[var(--accent)]">
            Manual order form
          </Link>
        </p>
      </div>
    </div>
  );
}
