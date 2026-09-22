import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Whether a request to a scheduled worker carries this deployment's
 * `CRON_SECRET`, and when it does not, why not.
 *
 * WHY THE "WHY NOT". Both workers answered every failure with a bare 401, and
 * there are at least four different failures behind that one number: no
 * secret on the deployment, no header arriving, a header in the wrong shape,
 * and a secret that differs between the scheduler and the deployment. On 22
 * September the founder spent an evening on a phone unable to tell them apart
 * -- a missing space, a keyboard's autocorrect, a variable set on the wrong
 * Vercel project and a deployment that predated the change all produce the
 * same "401 Unauthorized", and nothing reachable from a phone could say which.
 *
 * WHAT IS SAFE TO SAY. The reason, and a fingerprint of each side:
 *
 * - The fingerprint is a truncated HMAC keyed with a server-only value
 *   (`DATABASE_URL`), never a plain hash. A plain hash of the secret would let
 *   anyone test guesses offline, which matters most for exactly the weak,
 *   hand-typed secrets this exists to help with. Without the key a fingerprint
 *   is 32 random-looking bits.
 * - The received fingerprint is computed from what the caller sent, so it
 *   tells a caller nothing they did not already have. Comparing it against the
 *   expected one confirms a guess no faster than sending the guess, which is
 *   already possible.
 * - Nothing about the secret's length or content is returned.
 *
 * Two equal fingerprints and a 401 cannot happen; two different ones mean the
 * scheduler and the deployment hold different secrets, which is the one case a
 * person cannot otherwise see.
 */

export type CronAuthFailure =
  | "no_secret_configured"
  | "no_header"
  | "not_bearer"
  | "token_mismatch";

export type CronDiagnostic = {
  reason: CronAuthFailure;
  hint: string;
  /** What arrived. Null when nothing did. */
  received: {
    fingerprint: string | null;
    /** Leading or trailing whitespace inside the token, which never matches. */
    extraWhitespace: boolean;
  } | null;
  /** The deployment's secret, as a fingerprint. Null when there is none. */
  expected: { fingerprint: string | null } | null;
};

export type CronAuth = { ok: true } | { ok: false; diagnostic: CronDiagnostic };

const HINTS: Record<CronAuthFailure, string> = {
  no_secret_configured:
    "CRON_SECRET is not set on this deployment. Add it to the project that serves this domain, for Production, then redeploy.",
  no_header:
    "No Authorization header arrived. Check the scheduler is sending one, and that any built-in HTTP authentication option is off -- it replaces the header.",
  not_bearer:
    "The Authorization header must be the word Bearer, one space, then the secret.",
  token_mismatch:
    "The secret does not match. If the two fingerprints differ, the scheduler and this deployment hold different secrets: set the same one in both, then redeploy -- a changed variable only takes effect on a new deployment.",
};

/** A short, keyed fingerprint. Null when there is no key to fingerprint with. */
export function fingerprint(value: string): string | null {
  const key = process.env.DATABASE_URL?.trim();
  if (!key) return null;
  return createHmac("sha256", `nowww-cron-fingerprint\0${key}`).update(value).digest("hex").slice(0, 8);
}

function fail(
  reason: CronAuthFailure,
  secret: string | undefined,
  token?: string,
): CronAuth {
  return {
    ok: false,
    diagnostic: {
      reason,
      hint: HINTS[reason],
      received: token === undefined
        ? null
        : { fingerprint: fingerprint(token), extraWhitespace: token !== token.trim() },
      expected: secret ? { fingerprint: fingerprint(secret) } : null,
    },
  };
}

/**
 * Authenticate a scheduler.
 *
 * The accepting rule is unchanged from what both workers did: the trimmed
 * header must equal `Bearer <CRON_SECRET>` exactly, compared in constant time.
 * Everything else here only explains a refusal.
 */
export function cronAuth(req: Request): CronAuth {
  const secret = process.env.CRON_SECRET?.trim() || undefined;
  if (!secret) return fail("no_secret_configured", undefined);

  const header = req.headers.get("authorization")?.trim();
  if (!header) return fail("no_header", secret);

  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  if (expected.length === actual.length && timingSafeEqual(expected, actual)) return { ok: true };

  if (!header.startsWith("Bearer ")) return fail("not_bearer", secret);
  return fail("token_mismatch", secret, header.slice("Bearer ".length));
}
