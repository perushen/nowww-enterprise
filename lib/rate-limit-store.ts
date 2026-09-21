import { prisma } from "@/lib/prisma";
import { POLICIES, callerKey, consume, type Policy, type Verdict } from "@/lib/rate-limit";
import { jsonError } from "@/lib/api";
import { getErrorReason, logEvent, newRequestId } from "@/lib/observability";

/**
 * A rate-limit window that every instance shares.
 *
 * The in-process limiter says what it is in its own header: on a serverless
 * deployment each instance keeps its own counter, so the effective limit is the
 * policy times the number of live instances. That is a real reduction in
 * exposure and it is not a ceiling — and the number of instances is decided by
 * the traffic, which is decided by the caller. On the routes where each request
 * costs money, that is the wrong shape: a billed Mapbox route, a payment
 * provider session, a third-party model call.
 *
 * One upsert per request, which both advances the count and rolls the window
 * over, so two instances racing produce one counter rather than two.
 *
 * ON FAILING OPEN. If the counter cannot be read, this allows the request and
 * falls back to the in-process limiter. That is deliberate and it is a
 * trade-off, not an oversight: a limiter that refuses everything when its
 * storage is unavailable converts a database blip into a total outage, and the
 * in-process bound still applies, so the fallback is a weaker ceiling rather
 * than none. Every fallback is logged at error level, because a limiter quietly
 * running in degraded mode is how the ceiling disappears without anyone
 * noticing.
 */

/** Sweeping every call would double the cost of the cheap path. */
const SWEEP_PROBABILITY = 0.01;
const SWEEP_BATCH = 500;

/** Belt and braces for a caller that passes something unbounded. */
const MAX_KEY_LENGTH = 200;

export type DurableVerdict = Verdict & {
  /** True when the shared counter answered; false when this fell back. */
  shared: boolean;
};

/**
 * Count one request against a key, across every instance.
 *
 * The CASE expressions are what make this atomic: the window rollover and the
 * increment are decided inside the same statement that writes them, so two
 * instances arriving in the same millisecond cannot both decide the window has
 * expired and both reset the count to 1.
 */
export async function consumeShared(
  key: string,
  policy: Policy,
  now = new Date(),
): Promise<DurableVerdict> {
  if (key.length > MAX_KEY_LENGTH) key = key.slice(0, MAX_KEY_LENGTH);
  const windowEnd = new Date(now.getTime() + policy.windowMs);

  try {
    const rows = await prisma.$queryRaw<Array<{ count: number; windowEnd: Date }>>`
      INSERT INTO "RateLimitCounter" ("key", "count", "windowEnd")
      VALUES (${key}, 1, ${windowEnd})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "RateLimitCounter"."windowEnd" <= ${now} THEN 1
          ELSE "RateLimitCounter"."count" + 1
        END,
        "windowEnd" = CASE
          WHEN "RateLimitCounter"."windowEnd" <= ${now} THEN ${windowEnd}
          ELSE "RateLimitCounter"."windowEnd"
        END
      RETURNING "count", "windowEnd"
    `;

    const row = rows[0];
    if (!row) throw new Error("the counter returned no row");

    if (Math.random() < SWEEP_PROBABILITY) void sweepExpired(now);

    if (row.count > policy.limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((row.windowEnd.getTime() - now.getTime()) / 1000)),
        shared: true,
      };
    }
    return { allowed: true, remaining: policy.limit - row.count, retryAfterSeconds: 0, shared: true };
  } catch (err) {
    // Loud, because a limiter silently running at instance scope is how the
    // ceiling disappears without anyone noticing it has.
    logEvent("error", "rate_limit_store_unavailable", {
      requestId: newRequestId(null),
      outcome: "fell_back_to_in_process",
      reason: getErrorReason(err),
    });
    return { ...consume(key, policy, now.getTime()), shared: false };
  }
}

/**
 * Remove windows that have closed.
 *
 * Bounded and opportunistic. A row whose window has ended is dead weight, but
 * it is harmless dead weight — the upsert resets any row it finds expired — so
 * this never needs to keep up, and it must never become the expensive part of
 * a request. Failures are swallowed for the same reason: a sweep that cannot
 * run is not a reason to refuse a request that otherwise would have passed.
 */
export async function sweepExpired(now = new Date()): Promise<number> {
  try {
    const deleted = await prisma.$executeRaw`
      DELETE FROM "RateLimitCounter"
      WHERE "key" IN (
        SELECT "key" FROM "RateLimitCounter"
        WHERE "windowEnd" <= ${now}
        LIMIT ${SWEEP_BATCH}
      )
    `;
    return deleted;
  } catch {
    return 0;
  }
}

/**
 * Apply a policy against the shared counter.
 *
 * Deliberately lives here rather than beside `enforce` in lib/rate-limit.ts:
 * the store already imports the policies and the in-process fallback from
 * there, and putting this the other way round would make the two modules
 * import each other.
 *
 * Same shape as `enforce`, so a handler still reads as
 * `const limited = await enforceShared(...); if (limited) return limited;`
 */
export async function enforceShared(
  req: Request,
  name: keyof typeof POLICIES,
  actorId?: string | null,
  message?: string,
) {
  const policy = POLICIES[name];
  const verdict = await consumeShared(`${name}:${callerKey(req, actorId)}`, policy);
  if (verdict.allowed) return null;

  const response = jsonError(
    message || "Too many requests. Wait a moment and try again.",
    429,
    { retryAfterSeconds: verdict.retryAfterSeconds },
  );
  response.headers.set("Retry-After", String(verdict.retryAfterSeconds));
  return response;
}
