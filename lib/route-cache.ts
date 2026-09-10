/**
 * Short-lived ETA cache for paid routing calls.
 *
 * Tracking is polled by the customer and by the assigned driver, so an
 * uncached Mapbox Directions call per poll turns one trip into hundreds of
 * billed requests. Entries are keyed by the booking, the trip stage and the
 * driver position quantised to roughly 110 m, so ordinary GPS jitter reuses the
 * same answer.
 *
 * The store is per-process. On a serverless deployment each instance keeps its
 * own copy, which reduces call volume without being a distributed cache; a
 * shared store is the next step if the pilot needs a hard rate ceiling.
 */

export type CachedEta = {
  /** Minutes to the current target. */
  etaMin: number;
  /** Age of the underlying routing call, in seconds. */
  ageSeconds: number;
  /** False when routing failed and the previous answer is being reused. */
  fresh: boolean;
};

type Entry = { etaMin: number; computedAt: number };

/** Serve without recomputing. */
const FRESH_MS = 25_000;
/** Keep as a degraded fallback when routing fails. */
const FALLBACK_MS = 5 * 60_000;
const MAX_ENTRIES = 500;

const store = new Map<string, Entry>();

/** ~110 m of precision: enough to reuse a route across GPS jitter. */
export function quantise(value: number) {
  return Math.round(value * 1000) / 1000;
}

export function etaCacheKey(input: {
  bookingId: string;
  stage: string;
  lat: number;
  lng: number;
}) {
  return [
    input.bookingId,
    input.stage,
    quantise(input.lat),
    quantise(input.lng),
  ].join(":");
}

function prune(now: number) {
  for (const [key, entry] of store) {
    if (now - entry.computedAt > FALLBACK_MS) store.delete(key);
  }
  // Bound the map even if every entry is still within its fallback window.
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next();
    if (oldest.done) break;
    store.delete(oldest.value);
  }
}

/**
 * Return a cached ETA, or compute one. A failed computation degrades to the
 * last known value rather than inventing or dropping an estimate.
 */
export async function cachedEta(
  key: string,
  compute: () => Promise<number>,
  now: number = Date.now(),
): Promise<CachedEta | null> {
  const existing = store.get(key);
  if (existing && now - existing.computedAt < FRESH_MS) {
    return {
      etaMin: existing.etaMin,
      ageSeconds: Math.floor((now - existing.computedAt) / 1000),
      fresh: true,
    };
  }

  try {
    const etaMin = await compute();
    if (!Number.isFinite(etaMin) || etaMin < 0) throw new Error("Invalid route duration");
    store.set(key, { etaMin, computedAt: now });
    prune(now);
    return { etaMin, ageSeconds: 0, fresh: true };
  } catch {
    if (existing && now - existing.computedAt <= FALLBACK_MS) {
      return {
        etaMin: existing.etaMin,
        ageSeconds: Math.floor((now - existing.computedAt) / 1000),
        fresh: false,
      };
    }
    return null;
  }
}

/** Test hook. Not used by request handlers. */
export function resetEtaCache() {
  store.clear();
}
