"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Loader2, MapPin, Send } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ChatMessage = {
  role: "user" | "agent";
  content: string;
  bookingId?: string | null;
  bookingIds?: string[];
};

const suggestions = [
  "Ride to King Shaka Airport",
  "Sushi for two + a bottle of wine",
  "Skincare restock and vitamins",
  "Outfit for a weekend event",
  "Book a cab and groceries for when I arrive",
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
    <AppShell>
      <div className="container-app max-w-3xl py-6 sm:py-10">
        <div className="mb-6 text-center sm:mb-8">
          <div className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-primary">
            <MapPin className="h-3.5 w-3.5" />
            Durban
          </div>
          <h1 className="type-title">Talk to the agent</h1>
          <p className="type-body mx-auto mt-2 max-w-md">
            One message. Multi-service bookings powered by Grok.
          </p>
        </div>

        <div className="glass flex h-[min(70vh,640px)] flex-col rounded-3xl p-4 sm:p-6">
          <div className="flex-1 space-y-4 overflow-y-auto pr-1 sm:space-y-5">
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
                    "max-w-[88%] whitespace-pre-wrap rounded-3xl px-4 py-3 text-sm leading-relaxed sm:max-w-[80%] sm:px-5 sm:py-3.5 sm:text-[15px]",
                    m.role === "user"
                      ? "bg-primary font-medium text-black"
                      : "border border-white/10 bg-white/[0.04] text-zinc-200",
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
                        className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-zinc-400"
                      >
                        Track latest
                      </Link>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-sm text-primary">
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
                  className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-left text-xs text-zinc-400 transition hover:border-primary/40 hover:text-white"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p className="pb-2 text-center text-xs text-red-400">{error}</p>
          )}

          <div className="flex gap-2 border-t border-white/10 pt-4 sm:gap-3">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Order anything… (e.g. sushi + ride)"
              className="input-field flex-1 !rounded-2xl"
              disabled={loading}
              aria-label="Message the agent"
            />
            <Button
              type="button"
              onClick={() => void sendMessage()}
              disabled={loading || !input.trim()}
              className="h-12 shrink-0 rounded-2xl px-5 sm:px-6"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <>
                  <span className="hidden sm:inline">Send</span>
                  <Send className="h-5 w-5 sm:hidden" />
                </>
              )}
            </Button>
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-zinc-600">
          Liquor and cannabis require 18+ ID on delivery.{" "}
          <Link href="/order" className="text-zinc-400 hover:text-primary">
            Manual order form
          </Link>
        </p>
      </div>
    </AppShell>
  );
}
