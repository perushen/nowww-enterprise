"use client";

import { useEffect, type RefObject } from "react";

const MIN_KEYBOARD_REDUCTION = 120;

/** iOS can shrink only the visual viewport; Android can shrink both. */
export function useNoahKeyboardViewport(inputRef: RefObject<HTMLTextAreaElement | null>) {
  useEffect(() => {
    const form = inputRef.current?.form;
    const shell = form?.closest<HTMLElement>(".app-shell-fit");
    if (!form || !shell) return;
    const viewport = window.visualViewport;
    const phone = window.matchMedia("(max-width: 767px)");
    let baseline = Math.round(Math.max(window.innerHeight, viewport?.height ?? 0));
    let width = window.innerWidth;
    let frame = 0;

    const update = () => {
      frame = 0;
      const height = Math.round(viewport?.height ?? window.innerHeight);
      const layout = window.innerHeight;
      const zoomed = Math.abs((viewport?.scale ?? 1) - 1) > 0.02;
      const wasOpen = shell.hasAttribute("data-noah-keyboard");
      const active = document.activeElement;
      const editing = active instanceof HTMLElement && form.contains(active) &&
        active.matches("textarea, input:not([readonly]):not([disabled])");

      if (width !== window.innerWidth) {
        width = window.innerWidth;
        baseline = Math.max(layout, height);
      }
      if (!zoomed && !editing && !wasOpen) baseline = Math.max(layout, height);
      const open = phone.matches && !zoomed && height > 0 && (editing || wasOpen) &&
        Math.max(baseline, layout) - height >= MIN_KEYBOARD_REDUCTION;
      shell.toggleAttribute("data-noah-keyboard", open);
      if (open) shell.style.setProperty("--noah-usable-height", `${height}px`);
      else {
        shell.style.removeProperty("--noah-usable-height");
        if (!zoomed && !editing) baseline = Math.max(layout, height);
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    viewport?.addEventListener("resize", schedule);
    window.addEventListener("resize", schedule);
    form.addEventListener("focusin", schedule);
    form.addEventListener("focusout", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      window.removeEventListener("resize", schedule);
      form.removeEventListener("focusin", schedule);
      form.removeEventListener("focusout", schedule);
      shell.removeAttribute("data-noah-keyboard");
      shell.style.removeProperty("--noah-usable-height");
    };
  }, [inputRef]);
}
