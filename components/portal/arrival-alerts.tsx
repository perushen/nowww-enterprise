"use client";

import { useEffect, useRef, useState } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";
import { enableBrowserPush } from "@/lib/push/browser";

/**
 * Being told, out loud, that something needs you: a paid order for a store, a
 * job for a General.
 *
 * Both consoles only redrew a list. A store owner serving a counter, or a
 * General with the phone on the dashboard, does not watch a list, so a paid
 * order waited unseen. Now a new arrival chimes and vibrates, and the same
 * button turns on push for when the page is closed.
 *
 * Browsers allow sound only after the person has tapped something on the
 * page, so the chime is unlocked by "Turn on alerts" (or any earlier tap).
 */

let audio: AudioContext | null = null;

function context() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audio ??= new Ctor();
  return audio;
}

/** Two rising notes: short, distinct from a phone's own sounds, never startling. */
export function chime() {
  try {
    const ctx = context();
    if (ctx && ctx.state !== "suspended") {
      const now = ctx.currentTime;
      [660, 880].forEach((hz, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = hz;
        gain.gain.setValueAtTime(0.0001, now + i * 0.18);
        gain.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.16);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * 0.18);
        osc.stop(now + i * 0.18 + 0.17);
      });
    }
  } catch { /* sound is a courtesy; the list and the tab title still show it */ }
  try { navigator.vibrate?.([180, 90, 180]); } catch { /* not every phone vibrates */ }
}

/**
 * Chime when an id appears that was not there before. The first list loaded
 * is what was already waiting, and is not announced again: `loaded` says when
 * that first list has arrived, because the page starts with an empty one and
 * seeding from that announced everything already waiting.
 */
export function useArrivalChime(ids: string[], loaded: boolean) {
  const seen = useRef<Set<string> | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    if (!loaded) return;
    const current = key ? key.split(",") : [];
    if (seen.current === null) { seen.current = new Set(current); return; }
    const fresh = current.some((id) => !seen.current!.has(id));
    for (const id of current) seen.current.add(id);
    if (fresh) chime();
  }, [key, loaded]);
}

/** The one tap that unlocks the chime and asks for push. */
export function ArrivalAlerts({ what }: { what: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function turnOn() {
    setBusy(true);
    try {
      await context()?.resume();
      chime();
      setStatus(await enableBrowserPush(apiFetch));
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Alerts could not be turned on. Sound still plays while this page is open.");
    } finally { setBusy(false); }
  }

  return (
    <section className="card-surface flex flex-wrap items-center justify-between gap-3 p-4" aria-label="Alerts">
      <p className="text-sm">
        <strong>Hear {what} as they arrive.</strong>{" "}
        <span className="text-muted">{status ?? "Turn on sound here, and notifications for when this page is closed."}</span>
      </p>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void turnOn()}>
        <BellRing className="h-4 w-4" aria-hidden /> {busy ? "Turning on…" : "Turn on alerts"}
      </Button>
    </section>
  );
}
