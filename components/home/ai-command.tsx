"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  MapPin,
  Mic,
  ArrowRight,
  Loader2,
  Car,
  Utensils,
  Wine,
  Shirt,
  Heart,
  Package,
} from "lucide-react";
import { useSession } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NOAH } from "@/lib/noah";
import Link from "next/link";

const orderSuggestions = [
  "Skincare and makeup restock",
  "Craft gin and ice for a party",
  "Ride to King Shaka Airport",
  "Order sushi for two nearby",
  "Wine for dinner tonight",
  "Beauty favourites and fragrance",
  "Everything for a weekend braai",
  "Book a cab and groceries for when I arrive",
  "Outfit for a weekend event",
] as const;

/**
 * General offerings only. Regulated verticals (liquor, pharmacy)
 * are not mixed in here - they sit behind the single "Licensed" chip below,
 * which routes to the age-gated /licensed surface.
 */
const quickServices: Array<{
  label: string;
  href: string;
  icon: typeof Car;
  age?: boolean;
}> = [
  { label: "Ride", href: "/ride", icon: Car },
  { label: "Food", href: "/feed", icon: Utensils },
  { label: "Fashion", href: "/category/fashion", icon: Shirt },
  { label: "Beauty", href: "/category/beauty", icon: Heart },
  { label: "Parcels", href: "/category/delivery", icon: Package },
];

const FLIP_MS = 2800;
const FLIP_ANIM_MS = 320;

export function AiCommand() {
  const router = useRouter();
  const setLastPrompt = useSession((s) => s.setLastPrompt);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [flipPhase, setFlipPhase] = useState<"in" | "out">("in");
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (prompt.trim() || focused) return;

    let mid: number | undefined;
    const tick = window.setInterval(() => {
      setFlipPhase("out");
      mid = window.setTimeout(() => {
        setSuggestionIndex((i) => (i + 1) % orderSuggestions.length);
        setFlipPhase("in");
      }, FLIP_ANIM_MS / 2);
    }, FLIP_MS);

    return () => {
      window.clearInterval(tick);
      if (mid !== undefined) window.clearTimeout(mid);
    };
  }, [prompt, focused]);

  async function run(text: string) {
    const q = text.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setLastPrompt(q);
    try {
      const res = await fetch("/api/ai/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userLocation: "Durban",
          city: "Durban",
          preferences: [q],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not get recommendations");

      const rec = data.recommendations;
      if (typeof rec === "string") {
        setResult(rec);
      } else if (rec?.summary) {
        const lines = [
          rec.summary,
          ...(rec.recommendations ?? []).map(
            (r: { title?: string; reason?: string; etaMinutes?: number }) =>
              `• ${r.title ?? "Option"}${r.etaMinutes ? ` (~${r.etaMinutes} min)` : ""}${r.reason ? `: ${r.reason}` : ""}`,
          ),
        ];
        setResult(lines.join("\n"));
      } else {
        setResult(JSON.stringify(rec, null, 2));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setLoading(false);
    }
  }

  function useCurrentSuggestion() {
    if (prompt.trim()) {
      void run(prompt);
      return;
    }
    const suggestion = orderSuggestions[suggestionIndex];
    setPrompt(suggestion);
    void run(suggestion);
  }

  const showFlip = !prompt.trim() && !focused;

  return (
    <div className="mx-auto w-full max-w-xl space-y-5">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-full border border-foreground/10 bg-foreground/[0.04] px-3.5 py-1.5 text-xs font-medium text-muted shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] transition hover:border-primary/30 hover:text-foreground"
        >
          <MapPin className="h-3.5 w-3.5 text-primary" />
          Choose your location
        </button>
        <Link
          href="/agent"
          className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary/20"
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary/20 text-[9px] font-bold">
            N
          </span>
          Talk to {NOAH.name}
        </Link>
      </div>

      <p className="text-center text-xs text-muted">
        {NOAH.fullTitle} · {NOAH.role}
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          useCurrentSuggestion();
        }}
        className="glass glow-primary flex items-center gap-2 rounded-full p-1.5 pl-5 shadow-[0_16px_48px_-16px_rgb(0_0_0/0.85)] ring-1 ring-primary/15 transition focus-within:ring-primary/40"
      >
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary"
          title={NOAH.fullTitle}
        >
          N
        </span>
        <div className="relative h-12 flex-1">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={focused ? "Tell Noah what you need…" : ""}
            className="absolute inset-0 h-full w-full bg-transparent text-[15px] outline-none placeholder:text-muted sm:text-base"
            aria-label="Tell Noah what you need"
          />
          {showFlip && (
            <div
              className="omnibar-flip pointer-events-none absolute inset-0 flex items-center overflow-hidden"
              aria-hidden
            >
              <span
                key={`${suggestionIndex}-${flipPhase}`}
                className={cn(
                  "block truncate text-[15px] text-muted sm:text-base",
                  flipPhase === "in" ? "omnibar-flip-in" : "omnibar-flip-out",
                )}
              >
                {orderSuggestions[suggestionIndex]}
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-foreground/5 hover:text-primary"
          title="Voice (coming soon)"
          aria-label="Voice input"
        >
          <Mic className="h-5 w-5" />
        </button>
        <Button
          type="submit"
          size="icon"
          disabled={loading}
          className="h-11 w-11 shrink-0 rounded-full"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowRight className="h-4 w-4" />
          )}
        </Button>
      </form>

      <div className="flex justify-center gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] sm:gap-2.5 [&::-webkit-scrollbar]:hidden">
        {quickServices.map(({ label, href, icon: Icon, age }) => (
          <button
            key={label}
            type="button"
            onClick={() => router.push(href)}
            className="group flex min-w-[68px] shrink-0 flex-col items-center gap-2 rounded-2xl border border-foreground/[0.06] bg-foreground/[0.025] px-2.5 py-3 text-[11px] font-medium text-muted shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-primary/[0.08] hover:text-foreground active:scale-[0.98] sm:min-w-[76px] sm:px-3 sm:py-3.5 sm:text-xs"
          >
            <span className="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/12 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground sm:h-11 sm:w-11">
              <Icon className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.75} />
              {age && (
                <span className="absolute -right-1 -top-1 rounded-full bg-amber-400 px-1 text-[7px] font-bold text-primary-foreground">
                  18+
                </span>
              )}
            </span>
            {label}
          </button>
        ))}

        {/* Regulated goods live on their own surface, not inline with general */}
        <button
          type="button"
          onClick={() => router.push("/licensed")}
          aria-label="Licensed 18 plus store - liquor and pharmacy"
          className="group flex min-w-[68px] shrink-0 flex-col items-center gap-2 rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] px-2.5 py-3 text-[11px] font-medium text-warning/90 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition duration-200 hover:-translate-y-0.5 hover:border-amber-400/50 hover:bg-amber-400/[0.12] hover:text-foreground active:scale-[0.98] sm:min-w-[76px] sm:px-3 sm:py-3.5 sm:text-xs"
        >
          <span className="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-400/15 text-warning transition group-hover:bg-amber-400 group-hover:text-primary-foreground sm:h-11 sm:w-11">
            <Wine className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.75} />
            <span className="absolute -right-1 -top-1 rounded-full bg-amber-400 px-1 text-[7px] font-bold text-primary-foreground">
              18+
            </span>
          </span>
          Licensed
        </button>
      </div>

      {(result || error) && (
        <div className="card-surface p-5 sm:p-6">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary">
              N
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">{NOAH.name}</p>
              <p className="text-[11px] text-muted">{NOAH.role}</p>
            </div>
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          {result && (
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-foreground">
              {result}
            </pre>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => router.push("/agent")}>
              Continue with Noah
            </Button>
            <Button size="sm" variant="outline" onClick={() => router.push("/order")}>
              Order form
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => router.push("/ride")}
            >
              Book a ride
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
