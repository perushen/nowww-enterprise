"use client";
import { usePathname, useSearchParams } from "next/navigation";

/** Native history keeps filtering instant while Next preserves shareable/back state. */
export function useExploreFilters() {
  const params = useSearchParams();
  const pathname = usePathname();
  function update(values: Record<string, string | null>, push = false) {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value); else next.delete(key);
    }
    const url = pathname + (next.size ? "?" + next.toString() : "");
    if (push) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }
  return { params, update };
}
