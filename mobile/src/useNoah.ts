import { useCallback, useEffect, useRef, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { askNoah, quoteBasket, confirmBasket, readNativeConfirmation, nativeInitialRejection, type NoahProposal, type BasketQuote, type NoahPick } from "./api";
import { NOAH_HISTORY_LIMIT } from "../../lib/noah-context";
import { redactNoahPrompt } from "../../lib/noah/privacy";
import { currentSession, supabase } from "./session";
import { loadNativeRecovery, reserveNativeRecovery, clearNativeRecovery } from "./noah-recovery";
import { awaitWithSignal, requestSignal } from "./request-signal";

export type Turn = { role: "user"; text: string } | { role: "noah"; proposal: NoahProposal };
type Operation = "answer" | "quote" | "submit" | "recover";

/** Replies and signed reviews belong to one account and one focused screen. */
export function useNoah(options: { onPlaced?: () => void } = {}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const current = useRef<Turn[]>([]);
  const [busy, setBusy] = useState<Operation | null>(null);
  const [ready, setReady] = useState(false);
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const [accountRevision, setAccountRevision] = useState(0);
  const [requiresOrderCheck, setRequiresOrderCheck] = useState(false);
  const [originalQuoteId, setOriginalQuoteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<{ turn: number; quote: BasketQuote } | null>(null);
  const quoteRef = useRef<typeof quote>(null);
  const identity = useRef<string | null | undefined>(undefined);
  const focused = useRef(false);
  const initialized = useRef(false);
  const revision = useRef(0);
  const pending = useRef<{ controller: AbortController; operation: Operation } | null>(null);
  const uncertain = useRef(false);

  function commit(next: Turn[]) { current.current = next; setTurns(next); }
  function review(next: typeof quote) { quoteRef.current = next; setQuote(next); }
  const retire = useCallback(() => {
    revision.current++;
    if (pending.current?.operation === "submit") {
      uncertain.current = true; setRequiresOrderCheck(true);
      setError("Confirmation may have reached NOWWW. Check your orders before starting another basket.");
      quoteRef.current = null; setQuote(null);
    }
    pending.current?.controller.abort();
    pending.current = null;
    setBusy(null);
  }, []);
  const acceptIdentity = useCallback(async (id: string | null) => {
    const changed = identity.current !== undefined && identity.current !== id;
    if (changed) {
      retire(); current.current = []; setTurns([]);
      quoteRef.current = null; setQuote(null);
      uncertain.current = false; setRequiresOrderCheck(false); setOriginalQuoteId(null); setError(null);
      setAccountRevision(value => value + 1);
    }
    if (identity.current === id && initialized.current) return;
    identity.current = id;
    if (!focused.current) return;
    initialized.current = false; setReady(false); setRecoveryBlocked(false);
    const scope = ++revision.current;
    try {
      const marker = id ? await loadNativeRecovery(id,"commerce") : null;
      if (!focused.current || revision.current !== scope || identity.current !== id) return;
      uncertain.current = Boolean(marker); setRequiresOrderCheck(Boolean(marker)); setOriginalQuoteId(marker?.quoteId ?? null);
      if (marker) { quoteRef.current = null; setQuote(null); setError("A previous confirmation needs checking before another basket. Check the original request or open your orders."); }
      else setError(null);
      initialized.current = true; setReady(true);
    } catch {
      if (!focused.current || revision.current !== scope || identity.current !== id) return;
      uncertain.current = true; setRequiresOrderCheck(true); setRecoveryBlocked(true);
      setError("We could not read pending-request recovery. Retry the recovery check before continuing.");
    }
  }, [retire]);
  // Observe changes while the tab is hidden too; another customer's conversation
  // must never flash on screen when returning to a mounted tab.
  useEffect(() => {
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => { void acceptIdentity(session?.user.id ?? null); });
    return () => subscription?.data.subscription.unsubscribe();
  }, [acceptIdentity]);
  useFocusEffect(useCallback(() => {
    focused.current = true; initialized.current = false; setReady(false);
    let active = true;
    const before = revision.current;
    const initialization = requestSignal();
    void awaitWithSignal(currentSession(), initialization.signal).then(session => {
      if (active && before === revision.current && !initialized.current) return acceptIdentity(session?.user.id ?? null);
    }).catch(() => {
      if (active && !initialized.current) void acceptIdentity(null);
    }).finally(() => initialization.dispose());
    return () => { active = false; focused.current = false; initialized.current = false; initialization.cancel(); initialization.dispose(); retire(); };
  }, [acceptIdentity, retire]));

  function begin(operation: Operation) {
    if (!focused.current || !initialized.current || pending.current) return null;
    const controller = new AbortController();
    const id = ++revision.current;
    pending.current = { controller, operation }; setBusy(operation); setError(null);
    return { signal: controller.signal, current: () => focused.current && revision.current === id && !controller.signal.aborted };
  }
  function finish(work: NonNullable<ReturnType<typeof begin>>) {
    if (work.current()) { pending.current = null; setBusy(null); }
  }
  async function ask(text: string, before: Turn[]) {
    const work = begin("answer"); if (!work) return;
    review(null);
    try {
      const history = before.flatMap(t => t.role === "user" ? [t.text] : []).slice(-NOAH_HISTORY_LIMIT);
      const proposal = await askNoah(text, history, work.signal);
      if (work.current()) commit([...current.current, { role: "noah", proposal }]);
    } catch (e) { if (work.current()) setError(e instanceof Error ? e.message : "Noah could not answer that"); }
    finally { finish(work); }
  }
  async function send(raw: string, sendOptions: { fresh?: boolean } = {}) {
    const rawText = raw.trim();
    const text = redactNoahPrompt(rawText);
    if (rawText.length > 2000) { setError("Enter a request of up to 2,000 characters."); return; }
    if (!text || pending.current || !focused.current || !initialized.current) return;
    const before = sendOptions.fresh ? [] : current.current;
    commit([...before, { role: "user", text }]); await ask(text, before);
  }
  async function retry() {
    const all = current.current; const last = all.at(-1);
    if (last?.role === "user") await ask(last.text, all.slice(0, -1));
  }
  function reset() {
    retire(); commit([]); review(null);
    if (!uncertain.current) setError(null);
  }
  async function price(turn: number, items: NoahPick[] | undefined) {
    if (!items?.length) return;
    if (uncertain.current) { setError("Check your orders first. The previous confirmation may have reached NOWWW."); return; }
    const owner=identity.current;if(!owner){setError("Sign in to review your basket.");return;}
    const work = begin("quote"); if (!work) return;
    review(null);
    try {
      let marker;
      try{marker=await awaitWithSignal(loadNativeRecovery(owner,"commerce"),work.signal);}
      catch(e){if(work.current()){uncertain.current=true;initialized.current=false;setReady(false);setRecoveryBlocked(true);setRequiresOrderCheck(true);}throw e;}
      if(!work.current())return;
      if(marker){uncertain.current=true;setRequiresOrderCheck(true);setOriginalQuoteId(marker.quoteId);setError("A previous confirmation needs checking before another basket. Check the original request.");return;}
      const priced = await quoteBasket({ items, fulfillment: "collection" },owner,work.signal);
      if (work.current()) review({ turn, quote: priced });
    } catch (e) { if (work.current()) setError(e instanceof Error ? e.message : "That basket could not be priced"); }
    finally { finish(work); }
  }
  async function place() {
    const reviewed = quoteRef.current;
    if (!reviewed || uncertain.current) return false;
    if (reviewed.quote.expiresAt && reviewed.quote.expiresAt <= Date.now()) {
      review(null); setError("This quote expired. Price the basket again and review the new total."); return false;
    }
    const owner = identity.current;
    if (!owner) { setError("Sign in again before confirming this basket."); return false; }
    if (!reviewed.quote.id) { review(null); setError("This quote has no recovery reference. Price the basket again before confirming."); return false; }
    const work = begin("submit"); if (!work) return false;
    const quoteId = reviewed.quote.id;
    try {
      const saved = await awaitWithSignal(reserveNativeRecovery(owner,"commerce",quoteId,work.current), work.signal);
      if (!work.current()) return false;
      if (!saved.acquired) {
        uncertain.current = true; setRequiresOrderCheck(true); setOriginalQuoteId(saved.marker.quoteId); review(null);
        setError("A previous confirmation needs checking before another basket. Check the original request."); finish(work); return false;
      }
    } catch {
      if (work.current()) {uncertain.current=true;initialized.current=false;setReady(false);setRecoveryBlocked(true);setRequiresOrderCheck(true);review(null);setError("We could not save this order's recovery reference. Confirmation was not sent. Retry the recovery check before continuing.");}
      finish(work); return false;
    }
    setOriginalQuoteId(quoteId);
    let confirmed=false;
    try {
      const result = await confirmBasket(reviewed.quote.token,quoteId,owner,work.signal);
      if (!work.current()) return false;
      confirmed=true;
      const booking=await readNativeConfirmation(quoteId,owner,"commerce",work.signal);
      if(!work.current()||booking.id!==result.bookingId)return false;
      await awaitWithSignal(clearNativeRecovery(owner,"commerce",quoteId,work.current), work.signal);
      if (!work.current()) return false;
      setOriginalQuoteId(null); commit([]); review(null); options.onPlaced?.();
      router.push({ pathname: "/checkout", params: { bookingId: result.bookingId } });
      return true;
    } catch (error) {
      if (work.current()) {
        review(null);
        // Only an explicit server rejection establishes that this attempt did
        // not create an order. An old untyped 409 remains ambiguous.
        if (!confirmed && nativeInitialRejection(error)) {
          try { await awaitWithSignal(clearNativeRecovery(owner,"commerce",quoteId,work.current), work.signal); }
          catch {
            if (work.current()) { uncertain.current = true; setRequiresOrderCheck(true); setError("Confirmation was rejected, but the saved recovery reference could not be cleared. Check the original request before continuing."); }
            return false;
          }
          if (!work.current()) return false;
          uncertain.current = false; setRequiresOrderCheck(false); setOriginalQuoteId(null);
          setError(`${redactNoahPrompt(error instanceof Error?error.message:"Confirmation rejected.")} Price the basket again and review the new quote before confirming.`);
        } else {
          uncertain.current = true; setRequiresOrderCheck(true);
          setError("We could not verify confirmation. Check your orders before starting another basket. Payment is not confirmed here.");
        }
      }
      return false;
    } finally { finish(work); }
  }
  async function checkOriginal() {
    if (!uncertain.current || !originalQuoteId) return;
    const owner = identity.current; if (!owner) return;
    const work = begin("recover"); if (!work) return;
    try {
      const booking = await readNativeConfirmation(originalQuoteId,owner,"commerce",work.signal);
      if (!work.current()) return;
      await awaitWithSignal(clearNativeRecovery(owner,"commerce",originalQuoteId,work.current), work.signal);
      if (!work.current()) return;
      uncertain.current = false; setRequiresOrderCheck(false); setOriginalQuoteId(null);
      router.push({ pathname: "/track", params: { id: booking.id } });
    } catch (e) {
      if (work.current()) setError(e instanceof Error&&"status" in e&&e.status===404?"The original order is not visible yet and may still complete. Check again or open your orders. No new order was sent.":"We could not verify the original order yet. Check again or open your orders. No new order was sent.");
    } finally { finish(work); }
  }
  return { turns, accountRevision, requiresOrderCheck, recoveryBlocked, retryRecovery: () => void acceptIdentity(identity.current ?? null), canCheckOriginal: Boolean(originalQuoteId), checkOriginal, loading: busy !== null || !ready, operation: busy, error, quote, send, retry, reset, price, place,
    stop: () => {
      const operation = pending.current?.operation;
      if (operation && operation !== "submit") {
        retire();
        setError(operation === "answer" ? "Stopped waiting for this response. You can try again." : operation === "recover" ? "Stopped checking the original order. It may still complete; check your orders." : "Stopped waiting for this quote. Nothing was confirmed.");
      }
    },
    decline: () => { if (pending.current?.operation !== "submit") review(null); } };
}
export type Noah = ReturnType<typeof useNoah>;
