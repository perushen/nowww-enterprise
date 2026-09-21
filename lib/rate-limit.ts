import { jsonError } from "@/lib/api";

/**
 * Request limits on the expensive and the abusable.
 *
 * Some of these cost real money on every call — a routing request is billed,
 * a checkout session is a provider round trip. Others are abuse surfaces: code
 * requests, support cases, device registrations. None of them were limited.
 *
 * This is a fixed window held in process memory. On a serverless deployment each
 * instance keeps its own counter, so the effective limit is the policy times the
 * number of live instances. That is a real reduction in exposure and it is not a
 * hard ceiling; a shared store is the next step if the pilot needs one. It is
 * written down here rather than implied so nobody mistakes it for a guarantee.
 */

export type Policy = { limit: number; windowMs: number };

/** Named so the intent is visible at the call site rather than as two numbers. */
export const POLICIES = {
  /** Billed Mapbox routing. The tightest limit here. */
  routing: { limit: 20, windowMs: 60_000 },
  /** Provider round trip, and a funnel step nobody repeats honestly. */
  checkout: { limit: 10, windowMs: 60_000 },
  /** A driver reports every twenty seconds; this leaves generous headroom. */
  telemetry: { limit: 90, windowMs: 60_000 },
  /** Claiming is cheap to attempt and worth spamming, so it is bounded. */
  claim: { limit: 30, windowMs: 60_000 },
  /** Enough for a real problem, not enough to flood the queue. */
  support: { limit: 5, windowMs: 300_000 },
  /** A device registers on sign-in and on token rotation, not in a loop. */
  devices: { limit: 10, windowMs: 300_000 },
  /** A third-party model, billed per call. Tighter than our own routing. */
  externalAi: { limit: 10, windowMs: 300_000 },
  /**
   * Sign-up sends mail to an address the caller chose, so it is worth flooding.
   * Deliberately not tight: South African mobile networks share addresses, and
   * a demo on one connection must not lock real people out of registering.
   */
  auth: { limit: 15, windowMs: 600_000 },
  /** Public and unauthenticated, so keyed by address rather than account. */
  publicRead: { limit: 60, windowMs: 60_000 },
  /**
   * Sending a message. Generous for a real conversation at a closed gate, and
   * tight enough that the channel cannot be turned on someone as a way to harass
   * them faster than they can report it.
   */
  chat: { limit: 30, windowMs: 60_000 },
  /**
   * Typing, read receipts and polling. Both apps poll while a thread is open, so
   * this is headroom for that rather than a throttle on a person; it exists to
   * stop a client looping on every keystroke.
   */
  chatPresence: { limit: 120, windowMs: 60_000 },
  /**
   * Issuing an upload path, recording an upload, or signing a link to read one.
   *
   * Each upload costs two calls -- a path, then a report -- so a driver's five
   * documents are ten and a merchant's four are eight. Sixty in five minutes
   * therefore leaves room for retaking every photo several times, which people
   * do, while still bounding a signed-link endpoint that must not become a way
   * to enumerate storage or to hold a link open indefinitely by refreshing it.
   * Locking an applicant out of their own onboarding is the more expensive
   * failure here, and a report is worthless without a file that really arrived.
   */
  documents: { limit: 60, windowMs: 300_000 },
} as const satisfies Record<string, Policy>;

type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();
const MAX_KEYS = 10_000;

function prune(now: number) {
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }
  // Bound the map even under a flood of distinct keys.
  while (windows.size > MAX_KEYS) {
    const oldest = windows.keys().next();
    if (oldest.done) break;
    windows.delete(oldest.value);
  }
}

export type Verdict = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/** Count one request against a key. */
export function consume(key: string, policy: Policy, now = Date.now()): Verdict {
  const existing = windows.get(key);

  if (!existing || existing.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + policy.windowMs });
    if (windows.size > MAX_KEYS / 2) prune(now);
    return { allowed: true, remaining: policy.limit - 1, retryAfterSeconds: 0 };
  }

  if (existing.count >= policy.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count++;
  return { allowed: true, remaining: policy.limit - existing.count, retryAfterSeconds: 0 };
}

/**
 * Who to count against.
 *
 * An authenticated caller is counted by account, so one person cannot get more
 * by changing address. Anonymous callers fall back to the forwarded address,
 * which is spoofable — that is why the public policy is the loosest one here and
 * why nothing sensitive relies on it.
 */
export function callerKey(req: Request, actorId?: string | null) {
  if (actorId) return `user:${actorId}`;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = req.headers.get("x-real-ip")?.trim();
  return `ip:${forwarded || real || "unknown"}`;
}

/**
 * Apply a policy, returning a 429 when the caller has had their share.
 *
 * Returns null when the request may proceed, so a handler reads as
 * `const limited = enforce(...); if (limited) return limited;`
 */
export function enforce(
  req: Request,
  name: keyof typeof POLICIES,
  actorId?: string | null,
  message?: string,
) {
  const policy = POLICIES[name];
  const verdict = consume(`${name}:${callerKey(req, actorId)}`, policy);
  if (verdict.allowed) return null;

  const response = jsonError(
    message || "Too many requests. Wait a moment and try again.",
    429,
    { retryAfterSeconds: verdict.retryAfterSeconds },
  );
  response.headers.set("Retry-After", String(verdict.retryAfterSeconds));
  return response;
}

/** Test hook. Not used by request handlers. */
export function resetRateLimits() {
  windows.clear();
}
