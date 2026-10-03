import { useRef, useState } from "react";
import { router } from "expo-router";
import {
  askNoah, quoteBasket, confirmBasket,
  type NoahProposal, type BasketQuote, type NoahPick,
} from "./api";

/**
 * One conversation with Noah, shared by the home card and the Noah tab, as
 * components/agent/use-noah.ts is on the website.
 *
 * Noah proposes; nothing is ordered until the server has priced a basket and
 * the customer has said yes to that price. The price travels in a signed
 * token, so nothing between the quote and the confirmation can change it.
 */

export type Turn = { role: "user"; text: string } | { role: "noah"; proposal: NoahProposal };

export function useNoah(options: { onPlaced?: () => void } = {}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  // The conversation as of this instant: a reply must append to whatever the
  // conversation holds when it lands, not to what it held when it was sent.
  const current = useRef<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The one basket being priced, and which of Noah's answers it came from. */
  const [quote, setQuote] = useState<{ turn: number; quote: BasketQuote } | null>(null);

  function commit(next: Turn[]) {
    current.current = next;
    setTurns(next);
  }

  async function ask(text: string, before: Turn[]) {
    setLoading(true);
    setError(null);
    setQuote(null);
    try {
      const history = before.flatMap((t) => (t.role === "user" ? [t.text] : []));
      const proposal = await askNoah(text, history);
      commit([...current.current, { role: "noah", proposal }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Noah could not answer that");
    } finally {
      setLoading(false);
    }
  }

  /** `fresh` starts a new conversation with this message, as the home card does. */
  async function send(raw: string, options: { fresh?: boolean } = {}) {
    const text = raw.trim();
    if (!text || loading) return;
    const before = options.fresh ? [] : current.current;
    commit([...before, { role: "user", text }]);
    await ask(text, before);
  }

  /** Re-send the message that failed. It is already in the conversation, so it is not added twice. */
  async function retry() {
    const all = current.current;
    const last = all[all.length - 1];
    if (!last || last.role !== "user" || loading) return;
    await ask(last.text, all.slice(0, -1));
  }

  function reset() {
    commit([]);
    setError(null);
    setQuote(null);
  }

  /** Noah's picks, or one store's items from a plan. */
  async function price(turn: number, items: NoahPick[] | undefined) {
    if (!items?.length) return;
    setLoading(true);
    setError(null);
    try {
      // Collection, because a delivery address is a thing these screens do not
      // have and guessing one would price the wrong trip.
      setQuote({ turn, quote: await quoteBasket({ items, fulfillment: "collection" }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That basket could not be priced");
    } finally {
      setLoading(false);
    }
  }

  /** Place exactly the basket that was priced. True once it is placed. */
  async function place() {
    if (!quote) return false;
    setLoading(true);
    setError(null);
    try {
      const { bookingId } = await confirmBasket(quote.quote.token);
      reset();
      options.onPlaced?.();
      // Straight to payment, for the same reason a confirmed ride goes there:
      // an order nobody pays for is an order nobody prepares.
      router.push({ pathname: "/checkout", params: { bookingId } });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That order could not be placed");
      return false;
    } finally {
      setLoading(false);
    }
  }

  return { turns, loading, error, quote, send, retry, reset, price, place, decline: () => setQuote(null) };
}

export type Noah = ReturnType<typeof useNoah>;
