"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";

import { Moon, Sun } from "lucide-react";

export type ThemePreference = "system" | "light" | "dark";
const ThemeContext = createContext({ preference: "system" as ThemePreference, resolved: "light", setTheme: (value: ThemePreference) => { void value; } });
const subscribe = (callback: () => void) => {
  window.addEventListener("nowww:theme", callback);
  window.addEventListener("storage", callback);
  return () => { window.removeEventListener("nowww:theme", callback); window.removeEventListener("storage", callback); };
};
const getPreference = (): ThemePreference => {
  try { const value = localStorage.getItem("nowww-theme"); return value === "dark" || value === "light" ? value : "system"; }
  catch { return "system"; }
};

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const preference = useSyncExternalStore(subscribe, getPreference, () => "system" as ThemePreference);
  const [resolved, setResolved] = useState("light");
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const next = preference === "system" ? (media.matches ? "dark" : "light") : preference;
      document.documentElement.dataset.theme = next;
      document.documentElement.style.colorScheme = next;
      /**
       * Read back from the token rather than repeating it. These were
       * hardcoded as #111714 and #f4f6f2 while --bg is #101418 and #f6f7f9,
       * so the browser chrome was a slightly different colour from the page
       * it framed. The mismatch is barely visible; the duplication is the
       * defect, because the next change to --bg would widen it silently.
       */
      const pageBackground = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
      if (pageBackground) {
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", pageBackground);
      }
      setResolved(next);
    };
    // Synchronize with the pre-paint script through a subscription callback.
    const timer = window.setTimeout(apply, 0);
    media.addEventListener("change", apply);
    return () => { clearTimeout(timer); media.removeEventListener("change", apply); };
  }, [preference]);
  function setTheme(value: ThemePreference) {
    const next = value === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : value;
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    setResolved(next);
    try { localStorage.setItem("nowww-theme", value); } catch { /* Theme still works for this session. */ }
    window.dispatchEvent(new Event("nowww:theme"));
  }
  return <ThemeContext.Provider value={{ preference, resolved, setTheme }}>{children}</ThemeContext.Provider>;
}
export const useTheme = () => useContext(ThemeContext);

export function ThemeSelector() {
  const { resolved, setTheme } = useTheme();
  const next = resolved === "dark" ? "light" : "dark";
  const label = `Switch to ${next} mode`;
  return <button type="button" className="theme-toggle" aria-label={label} title={label} onClick={() => setTheme(next)}>
    <Sun className="theme-toggle-sun" size={19} strokeWidth={1.7} aria-hidden="true" />
    <Moon className="theme-toggle-moon" size={19} strokeWidth={1.7} aria-hidden="true" />
  </button>;
}
