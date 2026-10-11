"use client";
import { useLayoutEffect, useRef, useState } from "react";
import type { NoahMessage } from "./use-noah";

/** Scroll only this conversation, and only when the reader was following it.
 * New replies land at their beginning, never at the end of a long plan.
 */
export function useNoahScroll(messages: NoahMessage[]) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const seen = useRef(0);
  const [unread, setUnread] = useState(false);
  function latest() {
    const container = scrollRef.current;
    const message = container?.querySelector<HTMLElement>("[data-noah-message]:last-of-type");
    // The message wrapper has siblings; select the last message explicitly.
    const all = container?.querySelectorAll<HTMLElement>("[data-noah-message]");
    const target = all?.[all.length - 1] ?? message;
    if (container && target) container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top;
    following.current = true;
    setUnread(false);
  }
  function onScroll() {
    const container = scrollRef.current;
    if (!container) return;
    following.current = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
  }
  useLayoutEffect(() => {
    if (messages.length === seen.current) return;
    seen.current = messages.length;
    if (!messages.length) { following.current = true; return; }
    const last = messages[messages.length - 1];
    if (last.role === "user" || following.current) latest();
    else setUnread(true);
  }, [messages]);
  return { scrollRef, onScroll, unread: messages.length > 0 && unread, latest };
}
