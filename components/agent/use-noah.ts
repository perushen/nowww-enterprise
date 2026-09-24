"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CommerceProduct } from "@/lib/agent-commerce";
import { detectSafety, safetyResponse, type SafetyResponse } from "@/lib/safety";
import type { MealPlan } from "@/lib/meal-plans";
import { apiFetch } from "@/lib/store";

/**
 * One conversation with Noah, usable anywhere.
 *
 * The home page and the Noah page used to hold two separate copies of this
 * logic, and the home page could not hold a conversation at all — it navigated
 * away the moment someone typed. This is the single engine both now share, so a
 * request started on the home page continues there, in place.
 */

export type NoahAction = {
  type: string;
  title: string;
  notes?: string;
  pickupQuery?: string;
  destinationQuery?: string;
};

export type NoahMessage = {
  role: "user" | "agent";
  content: string;
  actions?: NoahAction[];
  products?: CommerceProduct[];
  safety?: SafetyResponse;
  /** An answer from Noah's general knowledge, shown apart and labelled (directive §6). */
  knowledge?: string;
  knowledgeNote?: string;
  /** A meal worked out into baskets per store (directive §9, §10). */
  plan?: MealPlan;
};

/**
 * What Noah is doing while it works, said in plain words.
 *
 * These describe the steps the server actually takes in order — read the
 * request, look at what is listed nearby, choose what fits — rather than a
 * spinner, so the wait reads as progress. They advance on a timer because the
 * server does not stream, and they stop at the last step rather than looping,
 * so nothing claims to be happening that has already finished.
 */
export const THINKING_STEPS = ["Understanding your request", "Checking what's available nearby", "Choosing what fits"];

const STEP_MS = 1100;

export function useNoah({ city }: { city?: string } = {}) {
  const [messages, setMessages] = useState<NoahMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const lastAttempt = useRef<{ text: string; options: { budget?: string; context?: string } } | null>(null);
  const inFlight = useRef(false);

  // The conversation as of this instant. State alone is not enough: a request
  // needs the history synchronously, and a reply must append to whatever the
  // conversation holds when it lands, not to what it held when it was sent.
  const messagesRef = useRef<NoahMessage[]>([]);
  const commit = useCallback((next: NoahMessage[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  useEffect(() => {
    if (!loading) return;
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, THINKING_STEPS.length - 1)), STEP_MS);
    return () => clearInterval(timer);
  }, [loading]);

  const send = useCallback(
    async (text: string, options: { retry?: boolean; budget?: string; context?: string } = {}) => {
      const value = text.trim();
      if (!value || inFlight.current) return;
      inFlight.current = true;
      // Snapshot the request, including the discovery context and budget. A
      // transient failure must not turn retry into a different shopping request.
      lastAttempt.current = { text: value, options: { budget: options.budget, context: options.context } };
      setError("");
      setStep(0);
      setLoading(true);

      // A retry re-sends a message that is already in the conversation, so it is
      // not added twice, and it is not counted as its own history.
      const before = messagesRef.current;
      const history = options.retry ? before.slice(0, -1) : before;
      if (!options.retry) commit([...before, { role: "user", content: value }]);

      // Where the customer is (a category, a plan they chose) travels with the
      // message rather than being shown back to them in the conversation.
      const message = [value, options.budget ? "My budget is R" + options.budget + "." : "", options.context ?? ""]
        .filter(Boolean)
        .join("\n");

      try {
        // The server runs this same check first and only answers; it records
        // nothing. Running it here means someone in danger gets the numbers at
        // once, with no connection needed and without their words leaving the
        // phone.
        const danger = detectSafety(message);
        if (danger) {
          const safety = safetyResponse(danger);
          commit([...messagesRef.current, { role: "agent", content: safety.reply, actions: [], products: [], safety }]);
          return;
        }

        const res = await apiFetch("/api/agent/order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(45000),
          body: JSON.stringify({
            message,
            location: city ? { city } : undefined,
            history: history.map((m) => ({ role: m.role, content: m.content })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error("unavailable");
        const actions = Array.isArray(data.actions)
          ? data.actions.filter((a: NoahAction) => a && typeof a.title === "string" && a.type !== "CANNABIS")
          : [];
        commit([
          ...messagesRef.current,
          {
            role: "agent",
            content: data.reply || "Tell me a little more about what you need.",
            actions,
            products: Array.isArray(data.products) ? data.products : [],
            safety: data.mode === "safety" && data.safety ? data.safety : undefined,
            ...(data.plan && Array.isArray(data.plan.stores) ? { plan: data.plan as MealPlan } : {}),
            ...(typeof data.knowledge === "string" && data.knowledge
              ? { knowledge: data.knowledge, knowledgeNote: typeof data.knowledgeNote === "string" ? data.knowledgeNote : "" }
              : {}),
          },
        ]);
      } catch {
        setError("I couldn't reach the marketplace just then. Nothing has been ordered or booked.");
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
    },
    [city, commit],
  );

  const retry = useCallback(() => {
    const attempt = lastAttempt.current;
    if (attempt) void send(attempt.text, { ...attempt.options, retry: true });
  }, [send]);

  const reset = useCallback(() => {
    if (inFlight.current) return;
    commit([]);
    lastAttempt.current = null;
    setError("");
  }, [commit]);

  return { messages, loading, step, thinking: THINKING_STEPS[step], error, send, retry, reset };
}
