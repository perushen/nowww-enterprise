"use client";

import { useEffect, useId, useRef, useState } from "react";
import { getMapboxToken, isMapboxConfigured } from "@/lib/mapbox";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSelect?: (place: {
    address: string;
    lat: number;
    lng: number;
  }) => void;
  placeholder?: string;
};

type Suggestion = {
  id: string;
  place_name: string;
  center: [number, number];
};

/**
 * Address input with Mapbox Geocoding autocomplete (ZA / Durban bias).
 * Falls back to plain text when token is missing.
 */
export function AddressSearch({
  label,
  value,
  onChange,
  onSelect,
  placeholder,
}: Props) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = useId();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function handleChange(text: string) {
    onChange(text);
    if (!isMapboxConfigured()) {
      setSuggestions([]);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void fetchSuggestions(text, setSuggestions);
    }, 280);
  }

  return (
    <label className="relative block space-y-2 text-sm">
      <span className="text-muted">{label}</span>
      <input
        className="input-field"
        value={value}
        onChange={(e) => handleChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        aria-autocomplete="list"
        aria-controls={listId}
      />
      {suggestions.length > 0 && (
        <ul
          id={listId}
          className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-xl border border-foreground/10 bg-surface-elevated shadow-xl"
        >
          {suggestions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="w-full px-3 py-2.5 text-left text-sm text-foreground hover:bg-primary/10 hover:text-primary"
                onClick={() => {
                  onChange(s.place_name);
                  onSelect?.({
                    address: s.place_name,
                    lat: s.center[1],
                    lng: s.center[0],
                  });
                  setSuggestions([]);
                }}
              >
                {s.place_name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!isMapboxConfigured() && (
        <span className="text-[11px] text-muted">
          Address suggestions are currently unavailable.
        </span>
      )}
    </label>
  );
}

async function fetchSuggestions(
  q: string,
  set: (s: Suggestion[]) => void,
) {
  const token = getMapboxToken();
  if (!token || q.trim().length < 3) {
    set([]);
    return;
  }
  try {
    const url = new URL(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json`,
    );
    url.searchParams.set("access_token", token);
    url.searchParams.set("autocomplete", "true");
    url.searchParams.set("limit", "5");
    url.searchParams.set("country", "za");
    url.searchParams.set("proximity", "31.02,-29.86");

    const res = await fetch(url.toString());
    if (!res.ok) {
      set([]);
      return;
    }
    const data = (await res.json()) as {
      features?: Array<{
        id: string;
        place_name: string;
        center: [number, number];
      }>;
    };
    set(
      (data.features ?? []).map((f) => ({
        id: f.id,
        place_name: f.place_name,
        center: f.center,
      })),
    );
  } catch {
    set([]);
  }
}
