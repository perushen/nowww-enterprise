"use client";
import { useLayoutEffect, useRef } from "react";

/** Expand short drafts, then scroll inside the input instead of hiding the conversation. */
export function useNoahComposer(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 144) + "px";
  }, [value]);
  return ref;
}
