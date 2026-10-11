"use client";
import { useId, useState, type RefObject } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { NoahMark } from "@/components/site/noah-mark";
import { NoahThread } from "@/components/agent/noah-thread";
import type { useNoah } from "@/components/agent/use-noah";
import { useNoahScroll } from "@/components/agent/use-noah-scroll";

/**
 * Noah, inside Explore.
 *
 * The same engine and the same conversation as the home page and the Noah page,
 * not a second assistant. What Explore adds is context: which category the
 * customer is looking at, or which plan they chose, travels with each message so
 * Noah answers the question in front of them.
 */
export function ExploreNoah({
  noah,
  context,
  panelRef,
}: {
  noah: ReturnType<typeof useNoah>;
  context: string;
  panelRef?: RefObject<HTMLElement | null>;
}) {
  const [text, setText] = useState("");
  const inputId = useId();
  const { scrollRef, onScroll, unread, latest } = useNoahScroll(noah.messages);

  return (
    <section className="explore-noah" ref={panelRef} aria-label="Conversation with Noah">
      <div className="explore-noah-top">
        <div className="agent-identity">
          <span className="noah-symbol small"><NoahMark size={20} strokeWidth={1.5} /></span>
          <div>
            <strong>Noah</strong>
            <span>Nothing is ordered until you approve it</span>
          </div>
        </div>
        <button type="button" className="icon-button" aria-label="Close conversation" onClick={noah.reset} disabled={noah.loading}>
          <X size={18} />
        </button>
      </div>
      <div className="intent-thread" style={{ maxHeight: "min(55dvh, 560px)", overflowY: "auto" }} ref={scrollRef} onScroll={onScroll} tabIndex={0} role="log" aria-live="polite" aria-label="Conversation with Noah">
        <NoahThread messages={noah.messages} loading={noah.loading} thinking={noah.thinking} error={noah.error} onRetry={noah.retry} />

      </div>
      {unread && <button type="button" className="action-secondary" onClick={latest}>Read Noah’s latest reply</button>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value = text.trim();
          if (!value) return;
          setText("");
          void noah.send(value, { context });
        }}
      >
        <label htmlFor={inputId} className="sr-only">Reply to Noah</label>
        <input id={inputId} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a detail or ask something else" maxLength={1800} autoComplete="off" />
        <button className="send-button" aria-label="Send" disabled={!text.trim() || noah.loading}>
          <ArrowUpRight size={20} />
        </button>
      </form>
    </section>
  );
}

