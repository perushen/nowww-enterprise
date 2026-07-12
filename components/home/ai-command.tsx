"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Mic, Sparkles, ArrowUp, Loader2 } from "lucide-react";
import { aiIntents } from "@/lib/brand";
import { useSession } from "@/lib/store";
import { Button } from "@/components/ui/button";

export function AiCommand() {
  const router = useRouter();
  const setLastPrompt = useSession((s) => s.setLastPrompt);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(prompt);
        }}
        className="glass glow-primary flex items-center gap-2 rounded-2xl p-2 pl-4"
      >
        <Sparkles className="h-5 w-5 shrink-0 text-primary" />
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="What do you need right now?"
          className="h-12 flex-1 bg-transparent text-base outline-none placeholder:text-gray-500"
          aria-label="AI command"
        />
        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-gray-400 transition hover:bg-white/5 hover:text-primary"
          title="Voice (coming soon)"
          aria-label="Voice input"
        >
          <Mic className="h-5 w-5" />
        </button>
        <Button
          type="submit"
          size="icon"
          disabled={loading || !prompt.trim()}
          className="rounded-xl"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowUp className="h-4 w-4" />
          )}
        </Button>
      </form>

      <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {aiIntents.slice(0, 5).map((intent) => (
          <button
            key={intent.id}
            type="button"
            onClick={() => {
              setPrompt(intent.prompt);
              void run(intent.prompt);
            }}
            className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-2 text-left text-xs text-gray-300 transition hover:border-primary/40 hover:text-white"
          >
            {intent.prompt}
          </button>
        ))}
      </div>

      {(result || error) && (
        <div className="card-surface p-5">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">
            AI recommendations
          </p>
          {error && <p className="text-sm text-red-400">{error}</p>}
          {result && (
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-gray-200">
              {result}
            </pre>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => router.push("/order")}>
              Continue to order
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
