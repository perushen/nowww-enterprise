"use client";
import { useEffect, useRef, useState } from "react";

const suggestions = [
  "Plan a mutton curry for 8; I already have rice…",
  "Build a braai list for 10, including charcoal…",
  "Find a cooked chicken and drinks at FreshStop…",
  "Find bread, milk and eggs at Food Lover’s…",
  "Plan a vegetarian dinner for 4 under R250…",
  "Build a school lunch list for 5 weekdays…",
  "Compare smaller and larger packs of basmati rice…",
  "Help me plan a ride for 3 people…",
  "Help me send a parcel weighing 2kg…",
  "Find toothpaste, soap and laundry powder…",
];

export function useRotatingSuggestion(paused: boolean) {
  const [text, setText] = useState(suggestions[0]);
  const progress = useRef({ index: 0, length: suggestions[0].length, phase: "hold" });

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setTimeout>;
    function step() {
      const current = progress.current;
      const phrase = suggestions[current.index];
      if (reduced.matches) {
        current.length = phrase.length;
        current.phase = "hold";
        setText(phrase);
        return;
      }
      if (paused) return;
      if (document.visibilityState !== "visible") {
        timer = setTimeout(step, 250);
        return;
      }
      let delay = 48;
      if (current.phase === "hold") {
        current.phase = "erase";
        delay = 22;
      } else if (current.phase === "erase") {
        current.length = Math.max(0, current.length - 1);
        setText(phrase.slice(0, current.length));
        delay = 22;
        if (!current.length) {
          current.index = (current.index + 1) % suggestions.length;
          current.phase = "type";
          delay = 350;
        }
      } else {
        current.length = Math.min(phrase.length, current.length + 1);
        setText(phrase.slice(0, current.length));
        if (current.length === phrase.length) {
          current.phase = "hold";
          delay = 5000;
        }
      }
      timer = setTimeout(step, delay);
    }
    function motionChanged() {
      clearTimeout(timer);
      timer = setTimeout(step, 0);
    }
    timer = setTimeout(step, reduced.matches ? 0 : progress.current.phase === "hold" ? 5000 : 48);
    reduced.addEventListener("change", motionChanged);
    return () => { clearTimeout(timer); reduced.removeEventListener("change", motionChanged); };
  }, [paused]);
  return text;
}
