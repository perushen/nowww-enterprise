import { NextResponse } from "next/server";
import { logEvent, newRequestId } from "@/lib/observability";

export function jsonOk<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, { status: 200, ...init });
}

export function jsonCreated<T>(data: T) {
  return NextResponse.json(data, { status: 201 });
}

export function jsonError(
  error: string,
  status = 400,
  extra?: Record<string, unknown>,
) {
  return NextResponse.json({ error, ...extra }, { status });
}

/**
 * Messages that are for the log, not for the caller.
 *
 * Prisma names the datasource in its errors, so the old version of
 * getErrorMessage handed a signed-in caller our database host on any connection
 * blip -- measured, on two routes, before this existed:
 *
 *     Invalid `prisma.product.findMany()` invocation:
 *     Can't reach database server at `ep-...-pooler.eu-central-1.aws.neon.tech:5432`
 *
 * Forty-five call sites passed `err.message` through, because the `fallback`
 * argument only ever applied to a thrown non-Error. Marking every deliberate
 * throw in lib/ would be the thorough fix and a very large diff across the
 * dispatch, auth and money paths; this is the small one that closes the leak
 * today without changing a single message a person is meant to read.
 *
 * It works because the two kinds of string do not look alike. Every one of the
 * 92 messages lib/ throws for a person is a single line, and the longest is 85
 * characters; machine errors are multi-line, or long, or name a host, a port, a
 * file, a driver or an error code. So the shape is the test, and the bound is
 * generous on purpose.
 */
const MACHINERY =
  /prisma|invocation|postgres|sqlite|localhost|127\.0\.0\.1|:\d{4,5}\b|\.(?:ts|tsx|js|mjs|cjs):\d+|\bat\s+\w+\s*\(|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|\bP\d{4}\b|node_modules|neon\.tech|supabase\.co|amazonaws|Cannot read propert|is not a function|undefined is not|\bnull \(reading|Unexpected token|JSON at position|connection pool|connection string|datasource|database server|Raw query failed|Transaction (?:API )?(?:error|already closed)|deadlock|Timed out fetching|closed the connection|Socket timeout|query engine|schema engine/i;

/** The longest message lib/ writes for a person is 85 characters. */
const HUMAN_LIMIT = 200;

function writtenForAPerson(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > HUMAN_LIMIT) return false;
  if (/[\n\r]/.test(trimmed)) return false;
  return !MACHINERY.test(trimmed);
}

/**
 * The message a caller may see.
 *
 * A ValidationError is always shown: that class exists to carry a message
 * written for the caller, and lib/validate.ts is the only thing that throws it.
 * Anything else is shown only if it reads like prose rather than plumbing, and
 * what is withheld is logged so that suppressing it does not lose it.
 */
export function getErrorMessage(err: unknown, fallback = "Unexpected error") {
  // Compared by name as well as by prototype: a module loaded twice, or across a
  // vm realm in the suite, breaks instanceof while the name survives.
  const named = err as { name?: unknown; message?: unknown } | null;
  if (err instanceof Error && named?.name === "ValidationError") return err.message;

  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (raw && writtenForAPerson(raw)) return raw;

  if (raw) {
    // Loud, because a caller now sees the fallback and the real reason would
    // otherwise exist nowhere at all -- most of these routes have no observed()
    // wrapper to write it down for them.
    logEvent("error", "error_message_withheld", {
      requestId: newRequestId(null),
      reason: raw,
    });
  }
  return fallback;
}
