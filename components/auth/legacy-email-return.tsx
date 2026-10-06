"use client";
import { useEffect } from "react";

/** Compatibility for a provider redirect falling back to its Site URL. */
export function LegacyEmailReturn() {
  useEffect(() => {
    if (window.location.pathname === "/auth/confirm") return;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.has("access_token") && fragment.has("refresh_token") &&
      ["email", "magiclink", "signup"].includes(fragment.get("type") || "")) {
      window.location.replace("/auth/confirm" + window.location.hash);
    }
  }, []);
  return null;
}
