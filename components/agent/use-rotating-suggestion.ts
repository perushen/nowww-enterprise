"use client";
import { useEffect, useRef, useState } from "react";

const suggestions = [
  "Plan dinner for two within my budget…",
  "Help me plan my next ride…",
  "Explore food and grocery merchants…",
  "Help me plan a parcel delivery…",
  "Find beauty and everyday essentials…",
  "Turn my to-do list into a plan…",
  "Help me compare my options…",
  "Plan my day around my budget…",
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
          delay = 1900;
        }
      }
      timer = setTimeout(step, delay);
    }
    function motionChanged() {
      clearTimeout(timer);
      timer = setTimeout(step, 0);
    }
    timer = setTimeout(step, reduced.matches ? 0 : progress.current.phase === "hold" ? 1900 : 48);
    reduced.addEventListener("change", motionChanged);
    return () => { clearTimeout(timer); reduced.removeEventListener("change", motionChanged); };
  }, [paused]);
  return text;
}
