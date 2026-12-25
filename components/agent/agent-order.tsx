"use client";
import {isDirectOrderJson,matchesCustomerOrders} from "@/lib/customer-order-status";
import { NoahCustomerProfile } from "./noah-customer-profile";
import { useEffect, useState, useSyncExternalStore } from "react";
import { NoahWelcomePortrait } from "./noah-welcome-portrait";
import { useRotatingSuggestion } from "@/components/agent/use-rotating-suggestion";
import { useNoah } from "@/components/agent/use-noah";
import { useNoahScroll } from "@/components/agent/use-noah-scroll";
import { NoahThread } from "@/components/agent/noah-thread";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Plus, SlidersHorizontal } from "lucide-react";
import { NoahSendControl } from "./noah-composer-controls";
import styles from "./noah-conversation.module.css";
import { useNoahComposer } from "./use-noah-composer";
import { useNoahKeyboardViewport } from "./use-noah-keyboard-viewport";
import { AppShell } from "@/components/site/app-shell";
import { apiFetch, useSession } from "@/lib/store";
import { HELP_NOW, noahWelcome, returningGreeting } from "@/lib/noah-welcome";

export { actionHref } from "@/components/agent/noah-thread";

/**
 * Noah with the whole screen.
 *
 * The same engine as the home page. Rides are no longer diverted to /ride by a
 * pattern match before Noah sees them — that is what put "the airport tomorrow
 * at 6am" into a destination box. Noah reads the request and offers the ride
 * with the place it resolved.
 */
// The clock is read after hydration, as the home page does, so the server's
// time zone never reaches the markup. Until then the welcome has no greeting.
const noSubscription = () => () => {};
const minuteKey = () => String(Math.floor(Date.now() / 60_000));
const serverKey = () => "";

export function AgentOrder() {
  const search = useSearchParams();
  const city = useSession((s) => s.city);
  const noah = useNoah({ city: city || undefined });
  const newest = noah.messages.at(-1);
  const noahReplyTurn = !noah.error && newest?.role === "agent" && !newest.safety &&
    newest.taskState?.status !== "failed" && newest.taskState?.status !== "cancelled" ? noah.messages.length : 0;
  const [input, setInput] = useState(search.get("prompt") || "");
  const inputRef = useNoahComposer(input);
  useNoahKeyboardViewport(inputRef);
  const [budget, setBudget] = useState("");
  const [preferences, setPreferences] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const inConversation = noah.messages.length > 0;
  const suggestion = useRotatingSuggestion(inConversation || composerFocused || input.length > 0 || noah.loading);
  const { scrollRef, onScroll, unread, latest } = useNoahScroll(noah.messages);
  const minute = useSyncExternalStore(noSubscription, minuteKey, serverKey);
  const welcome = minute ? noahWelcome(new Date(Number(minute) * 60_000)) : null;
  const userId = useSession((s) => s.userId);
  const [welcomeBack, setWelcomeBack] = useState<string | null>(null);

  useEffect(() => useSession.subscribe((next, previous) => {
    if (next.userId === previous.userId) return;
    setInput(""); setBudget(""); setPreferences(false); setWelcomeBack(null);
  }), []);

  // A returning customer is greeted from their own latest order (directive §8).
  // Only an answer scoped to this customer counts, as on the home page.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const controller = new AbortController();
    const path = "/api/bookings?take=10";
    void apiFetch(path, { cache: "no-store", redirect:"error", signal: controller.signal })
      .then((res) => res.json().then((data) => ({ ok:isDirectOrderJson(res,new URL(path,window.location.origin).href),data })))
      .then(({ ok, data }) => {
        if (active && userId === useSession.getState().userId && ok && data.scope === "self" && matchesCustomerOrders(data,userId)) setWelcomeBack(returningGreeting(data.bookings));
      })
      .catch(() => { /* the time-of-day greeting still stands */ });
    return () => { active = false; controller.abort(); };
  }, [userId]);


  function send(text = input) {
    if (!text.trim() || noah.loading) return;
    setInput("");
    void noah.send(text, { budget: budget || undefined });
  }

  // Emergency help sends immediately; ordinary suggestions remain editable drafts.
  const chooseWelcomeStarter = (text: string) => text === HELP_NOW ? send(text) : setInput(text);

  return <AppShell fitViewport iris><main id="main-content" className="agent-workspace container-app iris-agent">
    <section className="conversation-panel" aria-label="Noah conversation"><header className="conversation-header iris-agent-header" data-presence={inConversation || noah.loading ? "thread" : "welcome"}><div className="agent-identity">{(inConversation || noah.loading) && <NoahWelcomePortrait thinking={noah.loading} replyTurn={noahReplyTurn} />}<div><strong>Noah</strong><span>Let&apos;s think it through.</span></div></div><button className="conversation-new" aria-label="New conversation" title="New conversation" disabled={noah.loading} onClick={noah.reset}><Plus size={19} /></button></header>
      <div ref={scrollRef} onScroll={onScroll} className={"conversation-scroll" + (!noah.messages.length && !noah.loading && !noah.error ? " is-welcome" : "")} tabIndex={0} role="log" aria-live="polite" aria-relevant="additions text" aria-label="Conversation messages">
        {!noah.messages.length && !noah.loading && <NoahCustomerProfile autoInvite />}
        {!noah.messages.length && !noah.loading && <div className="conversation-welcome"><NoahWelcomePortrait large greeting /><h2>What can I help with?</h2><p>{userId && welcomeBack ? welcomeBack : "Bring a list, plan dinner, or tell me what you need."}</p><div className="conversation-starters">{[{label:"Help me plan dinner",prompt:"Help me plan dinner around what I already have."},{label:"Check a FreshStop list",prompt:"Help me check a shopping list at FreshStop."}].map(({label,prompt}) => <button type="button" key={label} disabled={Boolean(input.trim())} onClick={() => {setInput(prompt); inputRef.current?.focus();}}>{label}<ArrowUpRight size={15} aria-hidden /></button>)}{welcome?.starters.includes(HELP_NOW) && <button type="button" onClick={() => chooseWelcomeStarter(HELP_NOW)}>{HELP_NOW}</button>}</div><details className="iris-more-ideas"><summary>More ideas</summary><div className="conversation-starters">{(welcome?.starters ?? ["Plan dinner for two", "Get me to the airport", "Send a parcel"]).filter(text => text !== HELP_NOW).map(text => <button type="button" disabled={Boolean(input.trim())} key={text} onClick={() => {chooseWelcomeStarter(text); inputRef.current?.focus();}}>{text}<ArrowUpRight size={15} aria-hidden /></button>)}</div></details></div>}
        <NoahThread messages={noah.messages} loading={noah.loading} thinking={noah.thinking} error={noah.error} notice={noah.notice} onRetry={noah.retry} />

      </div>
      {unread && <button type="button" className={styles.latest} onClick={latest}>Read Noah’s latest reply</button>}
      <form className={"conversation-composer " + styles.composer} onSubmit={(e) => { e.preventDefault(); send(); }}>{preferences && <a className="preferences-button" href="/profile#noah-preferences">Review Noah’s saved preferences</a>}{preferences && <label className="budget-field">Budget (optional, ZAR)<input type="number" min="1" max="100000" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="e.g. 350" /></label>}<div className="iris-agent-compose-field"><label htmlFor="noah-input" className="sr-only">Message Noah</label><textarea ref={inputRef} id="noah-input" placeholder={inConversation ? "Ask a follow-up…" : suggestion} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} rows={2} value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} /><NoahSendControl loading={noah.loading} disabled={!input.trim()} onStop={noah.stop} /></div><div className="iris-agent-compose-tools"><button className="preferences-button" type="button" onClick={() => setPreferences(!preferences)} aria-expanded={preferences}><SlidersHorizontal size={16} aria-hidden /> Preferences{budget ? ` · R${budget}` : ""}</button></div></form><p className="conversation-disclaimer">Review your basket and confirm before any order is created. Payment opens separately.</p>
    </section></main></AppShell>;
}

