"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CommerceProduct } from "@/lib/agent-commerce";
import { detectSafety, safetyResponse, type SafetyResponse } from "@/lib/safety";
import type { MealPlan } from "@/lib/meal-plans";
import { readProfileOperation, type ProfileLearningCandidate } from "@/lib/noah-customer-profile";
import { apiFetch, useSession } from "@/lib/store";
import type { NoahTaskState } from "@/lib/noah/task-state";
import type { NoahResearchResult } from "@/lib/noah/research";
import { coarseNoahArea, redactNoahPrompt } from "@/lib/noah/privacy";
import { NOAH_MESSAGE_LIMIT, noahDialogue, webNoahHistory } from "@/lib/noah-context";
import type { NoahSupportDraft } from "@/lib/noah/support-action-contract";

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
  preferenceSuggestion?: ProfileLearningCandidate;
  content: string;
  supportDraft?: NoahSupportDraft;
  actions?: NoahAction[];
  products?: CommerceProduct[];
  safety?: SafetyResponse;
  /** An answer from Noah's general knowledge, shown apart and labelled (directive §6). */
  knowledge?: string;
  knowledgeNote?: string;
  /** A meal worked out into baskets per store (directive §9, §10). */
  plan?: MealPlan;
  taskState?: NoahTaskState;
  research?: NoahResearchResult;
  recipe?: NoahRecipe;
  basketUpdate?: { status: "added" | "blocked"; message: string };
};

export type NoahRecipe = {
  title: string;
  servings: number;
  ingredients: Array<{ name: string; amount: number | null; unit: string }>;
  steps: string[];
  missingIngredients: string[];
};

function readRecipe(value: unknown): NoahRecipe | undefined {
  if (!value || typeof value !== "object") return;
  const recipe = value as NoahRecipe;
  if (typeof recipe.title !== "string" || !Number.isInteger(recipe.servings) || recipe.servings < 1 || recipe.servings > 60 || !Array.isArray(recipe.ingredients) || !Array.isArray(recipe.steps)) return;
  const ingredients = recipe.ingredients.slice(0, 30).filter(item => item && typeof item.name === "string" && typeof item.unit === "string" && (item.amount === null || Number.isFinite(item.amount) && item.amount > 0));
  if (!ingredients.length) return;
  return { title: recipe.title.slice(0, 140), servings: recipe.servings, ingredients, steps: recipe.steps.filter(step => typeof step === "string").slice(0, 20), missingIngredients: Array.isArray(recipe.missingIngredients) ? recipe.missingIngredients.filter(item => typeof item === "string").slice(0, 30) : [] };
}

/**
 * What Noah is doing while it works, said in plain words.
 *
 * The request is pending. The server does not stream individual stages, so
 * this notice never claims that stock checks or product matching have finished.
 */
// A pending request is observable; inventory-checking stages are not streamed.
export const THINKING_STEPS = ["Noah is working on your request"];

export function useNoah({ city }: { city?: string } = {}) {
  const [messages, setMessages] = useState<NoahMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const step = 0;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lastAttempt = useRef<{ text: string; options: { budget?: string; context?: string }; operation: number } | null>(null);
  const nextBasketOperation = useRef(0);
  const appliedBasketOperations = useRef(new Set<number>());
  const inFlight = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const generation = useRef(0);

  // The conversation as of this instant. State alone is not enough: a request
  // needs the history synchronously, and a reply must append to whatever the
  // conversation holds when it lands, not to what it held when it was sent.
  const messagesRef = useRef<NoahMessage[]>([]);
  const commit = useCallback((next: NoahMessage[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  useEffect(() => {
    const invalidate = () => { generation.current++; pending.current?.abort(); };
    const unsubscribe = useSession.subscribe((next, previous) => { if (next.userId !== previous.userId) { invalidate(); inFlight.current = false; commit([]); lastAttempt.current = null; setError(""); setNotice(""); setLoading(false); } });
    return () => { unsubscribe(); invalidate(); };
  }, [commit]);

  const send = useCallback(
    async (text: string, options: { retry?: boolean; budget?: string; context?: string } = {}) => {
      const rawValue = text.trim();
      if (!rawValue || inFlight.current) return;
      const rawMessage = [rawValue, options.budget ? "My budget is R" + options.budget + "." : "", options.context ?? ""].filter(Boolean).join("\n");
      // Safety sees the original request locally before private text is removed.
      const danger = detectSafety(rawMessage);
      const value = redactNoahPrompt(rawValue).slice(0, NOAH_MESSAGE_LIMIT);
      inFlight.current = true;
      const requestOwner = useSession.getState().userId;
      const requestGeneration = ++generation.current;
      const controller = new AbortController();
      pending.current = controller;
      // Snapshot the request, including the discovery context and budget. A
      // transient failure must not turn retry into a different shopping request.
      const basketOperation = options.retry && lastAttempt.current ? lastAttempt.current.operation : ++nextBasketOperation.current;
      lastAttempt.current = { text: value, options: { budget: options.budget ? redactNoahPrompt(options.budget) : undefined, context: options.context ? redactNoahPrompt(options.context) : undefined }, operation: basketOperation };
      setError("");
      setNotice("");
      setLoading(true);

      // A retry re-sends a message that is already in the conversation, so it is
      // not added twice, and it is not counted as its own history.
      const before = messagesRef.current;
      const history = options.retry ? before.slice(0, -1) : before;
      if (!options.retry) commit([...before, { role: "user", content: value }]);

      // Where the customer is (a category, a plan they chose) travels with the
      // message rather than being shown back to them in the conversation.
      const message = redactNoahPrompt(rawMessage).slice(0, NOAH_MESSAGE_LIMIT);
      const requestHistory = webNoahHistory(history).map((content) => ({ role: "user", content: redactNoahPrompt(content).slice(0, NOAH_MESSAGE_LIMIT) }));
      const conversation = noahDialogue(history.map(turn => ({ role: turn.role, content: redactNoahPrompt((turn.recipe ? "Recipe: " + JSON.stringify(turn.recipe) + "\n" : "") + turn.content) })));
      // Bound the actual UTF-8 request, including both histories and the
      // current message. Trim duplicated dialogue before losing independent
      // user constraints; retain the latest reply for references like "those".
      const encoder = new TextEncoder();
      const area = coarseNoahArea(city);
      const requestBody = { message, location: area ? { city: area } : undefined, history: requestHistory, conversation };
      const bodyBytes = () => encoder.encode(JSON.stringify(requestBody)).byteLength;
      while (conversation.length > 2 && bodyBytes() > 60_000) conversation.shift();
      while (requestHistory.length && bodyBytes() > 60_000) requestHistory.shift();
      while (conversation.length && bodyBytes() > 60_000) conversation.shift();

      try {
        // The server runs this same check first and only answers; it records
        // nothing. Running it here means someone in danger gets the numbers at
        // once, with no connection needed and without their words leaving the
        // phone.
        if (danger) {
          const safety = safetyResponse(danger);
          commit([...messagesRef.current, { role: "agent", content: safety.reply, actions: [], products: [], safety }]);
          return;
        }

        const res = await apiFetch("/api/agent/order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.any([AbortSignal.timeout(45000), controller.signal]),
          body: JSON.stringify(requestBody),
        });
        const data = await res.json();
        if (requestOwner !== useSession.getState().userId || requestGeneration !== generation.current) return;
        if (!res.ok) throw new Error("unavailable");
        const actions = Array.isArray(data.actions)
          ? data.actions.filter((a: NoahAction) => a && typeof a.title === "string" && a.type !== "CANNABIS")
          : [];
        let basketUpdate: NoahMessage["basketUpdate"];
        if (data.basketIntent === "add" && Array.isArray(data.basketItems) && !appliedBasketOperations.current.has(basketOperation)) {
          const products = Array.isArray(data.products) ? data.products as CommerceProduct[] : [];
          const lines = data.basketItems as Array<{ productId: string; quantity: number }>;
          const selected = lines.map(line => ({ line, product: line && products.find(product => product?.id === line.productId) }));
          if (!lines.length || lines.length > 20 || selected.some(({ line, product }) => !line || !product || product.proposalOnly || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 20)) {
            basketUpdate = { status: "blocked", message: "These ingredients could not be added as an orderable basket. Review the listed matches and missing ingredients below." };
          } else {
            // Synchronous, all-or-nothing local staging only. Checkout still
            // validates the catalogue, price and availability on the server.
            const result = useSession.getState().addCartItems(selected.map(({ line, product }) => ({ id: product!.id, name: product!.name, price: product!.priceCents / 100, vendor: product!.merchant, vendorId: product!.vendorId, category: product!.category, qty: line.quantity })));
            if (result.ok) {
              appliedBasketOperations.current.add(basketOperation);
              basketUpdate = { status: "added", message: `Added ${lines.length} ${lines.length === 1 ? "ingredient match" : "ingredient matches"} to your basket. Check quantities and anything missing before checkout.` };
            } else basketUpdate = { status: "blocked", message: result.message + " No ingredients from this request were added." };
          }
        }
        const recipe = readRecipe(data.recipe);
        commit([
          ...messagesRef.current,
          {
            role: "agent",
            content: data.reply || "Tell me a little more about what you need.",
            actions,
            products: Array.isArray(data.products) ? data.products : [],
            ...(data.supportDraft?.kind === "support" && typeof data.supportDraft.token === "string" && typeof data.supportDraft.operationId === "string" ? { supportDraft: data.supportDraft as NoahSupportDraft } : {}),
            ...(recipe ? { recipe } : {}),
            ...(basketUpdate ? { basketUpdate } : {}),
            ...(data.preferenceSuggestion && typeof data.preferenceSuggestion.prompt === "string" && data.preferenceSuggestion.prompt.length <= 250 && readProfileOperation({ op: "update", answers: { [data.preferenceSuggestion.questionId]: data.preferenceSuggestion.value } }) ? { preferenceSuggestion: data.preferenceSuggestion as ProfileLearningCandidate } : {}),
            safety: data.mode === "safety" && data.safety ? data.safety : undefined,
            ...(data.plan && Array.isArray(data.plan.stores) ? { plan: data.plan as MealPlan } : {}),
            ...(data.taskState?.version === 1 && Array.isArray(data.taskState.unresolvedInputs) && Array.isArray(data.taskState.draftActions) ? { taskState: data.taskState as NoahTaskState } : {}),
            ...(data.research && Array.isArray(data.research.cards) && Array.isArray(data.research.sources) ? { research: data.research as NoahResearchResult } : {}),
            ...(typeof data.knowledge === "string" && data.knowledge
              ? { knowledge: data.knowledge, knowledgeNote: typeof data.knowledgeNote === "string" ? data.knowledgeNote : "" }
              : {}),
          },
        ]);
      } catch {
        if (requestOwner !== useSession.getState().userId || requestGeneration !== generation.current) return;
        setError(typeof navigator !== "undefined" && !navigator.onLine
          ? "You’re offline. Your message is saved here; reconnect and try again."
          : "Noah’s reply didn’t arrive. Your message is saved here; try again when you’re ready.");
      } finally {
        if (requestGeneration === generation.current) { inFlight.current = false; pending.current = null; setLoading(false); }
      }
    },
    [city, commit],
  );

  const retry = useCallback(() => {
    const attempt = lastAttempt.current;
    if (attempt) void send(attempt.text, { ...attempt.options, retry: true });
  }, [send]);

  // This stops a read-only conversation request. It is not an order cancellation.
  const stop = useCallback(() => {
    if (!inFlight.current) return;
    generation.current++;
    pending.current?.abort();
    pending.current = null;
    inFlight.current = false;
    setLoading(false);
    setError("");
    setNotice("Stopped waiting for this reply. You can retry it or send a new message.");
  }, []);

  const reset = useCallback(() => {
    if (inFlight.current) return;
    commit([]);
    lastAttempt.current = null;
    setError("");
    setNotice("");
  }, [commit]);

  return { messages, loading, step, thinking: THINKING_STEPS[step], error, notice, send, retry, stop, reset };
}

