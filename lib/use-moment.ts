"use client";

import { useSyncExternalStore } from "react";
import { momentFor, type MomentContext } from "@/lib/context";

/**
 * The current moment, read on the client only.
 *
 * Pages that use this are prerendered, so the server's idea of "now" is build
 * time. Reading the clock through useSyncExternalStore gives the server an
 * empty snapshot and the browser its real one: no hydration mismatch, and no
 * state set inside an effect. The key changes once a minute at most, so the
 * suggestions do not churn while somebody is reading them.
 *
 * Extracted because a second surface needed it. Two copies of a clock drift in
 * the way everything duplicated in this codebase has drifted, and the greeting
 * is the first thing a person reads.
 *
 * Returns null on the server and on the first client render, which is the
 * honest answer -- callers fall back to something not time-dependent.
 */
const noSubscription = () => () => {};
const minuteKey = () => String(Math.floor(Date.now() / 60_000));
const serverKey = () => "";

export function useMoment(): MomentContext | null {
  const key = useSyncExternalStore(noSubscription, minuteKey, serverKey);
  return key ? momentFor(new Date(Number(key) * 60_000)) : null;
}
