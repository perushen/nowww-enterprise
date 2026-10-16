"use client";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { NoahMessage } from "./use-noah";

const nearBottom = (container: HTMLDivElement) => container.scrollHeight - container.scrollTop - container.clientHeight < 64;

/** Keep the conversation local to its panel and respect a reader who scrolled away. */
export function useNoahScroll(messages: NoahMessage[]) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const seen = useRef<NoahMessage[]>([]);
  const [unread, setUnread] = useState(false);
  const hasMessages = messages.length > 0;

  const latest = useCallback(() => {
    const container = scrollRef.current;
    const all = container?.querySelectorAll<HTMLElement>("[data-noah-message]");
    const target = all?.[all.length - 1];
    if (container && target) {
      // Start at the beginning of a long reply, so its answer is not skipped.
      container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top;
      following.current = nearBottom(container);
    }
    setUnread(false);
  }, []);
  function onScroll() {
    const container = scrollRef.current;
    if (!container) return;
    following.current = nearBottom(container);
    if (following.current) setUnread(false);
  }
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = messages;
    if (!messages.length) { following.current = true; return; }
    if (messages === before) return;
    if (!following.current) {
      const frame = requestAnimationFrame(() => setUnread(true));
      return () => cancelAnimationFrame(frame);
    }
    const container = scrollRef.current;
    if (!container) return;
    if (messages.length > before.length) latest();
    else {
      // A streamed update follows only while the reader is at the bottom.
      container.scrollTop = container.scrollHeight;
      following.current = nearBottom(container);
    }
  }, [messages, latest]);

  // Resizing the panel (including the mobile keyboard) preserves the reader's
  // position. Content expansion is deliberately not observed or auto-scrolled.
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    let height = container.clientHeight;
    const observer = new ResizeObserver(() => {
      const next = container.clientHeight;
      if (next !== height && following.current) container.scrollTop = container.scrollHeight;
      height = next;
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [hasMessages]);
  return { scrollRef, onScroll, unread: messages.length > 0 && unread, latest };
}
