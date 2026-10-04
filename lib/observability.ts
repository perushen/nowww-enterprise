import { randomUUID } from "node:crypto";

/**
 * What happened, in a line you can search, without saying who it happened to.
 *
 * The constraint that shapes this file: NOWWW's logs go to a hosting provider's
 * console, which is a third party, is searchable by anyone with dashboard
 * access, and is retained on their schedule rather than ours. So a log line is a
 * disclosure. A customer's phone number reaching it is the same leak as a
 * projection exposing it, with none of the review a projection gets.
 *
 * Two rules follow, and both are enforced rather than documented:
 *
 * 1. **Fields are allow-listed, not deny-listed.** `LogFields` is a closed type.
 *    There is no field for a phone number, an email, an address, a handover code
 *    or a message body, so logging one is a type error rather than an oversight.
 *    A deny-list would have to anticipate every future mistake; this cannot.
 *
 * 2. **Free text is scrubbed anyway.** `reason` carries error messages, and an
 *    error message is the one string that routinely quotes user input back —
 *    a database driver naming the duplicate value, a validator echoing the
 *    field. So it goes through the same contact-detail redaction the chat uses,
 *    and is truncated.
 *
 * The request id is the thread between a customer saying "it failed" and the
 * line that says why. It is returned to the caller as `x-request-id` and, on an
 * error, as `reference` in the body, so the founder can read it off a phone
 * screen and search for it.
 */

/** Mirrors the chat redaction: a run of digits long enough to be a number. */
const DIGIT_RUN = /\(?\+?\d[\d\s().+-]{6,}\d/g;
const EMAIL = /[^\s@]+@[^\s@]{2,}\.[a-z]{2,}/gi;
/** A bearer token, an API key, a signed URL fragment. */
const SECRETISH = /\b(?:sk|pk|whsec|rk)_[A-Za-z0-9_-]{8,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

const MAX_REASON = 300;

/**
 * The complete set of things a log line may say. Adding a field here is a
 * deliberate act with a reviewer; that is the point.
 */
 type LogFields = {
  /** Ties every line of one request together, and is given back to the caller. */
  requestId: string;
  /** The route pattern, never the resolved URL — a URL can carry a query. */
  route?: string;
  method?: string;
  status?: number;
  /** Milliseconds, rounded. Slow is a symptom worth seeing. */
  ms?: number;
  /** Opaque identifiers. Not names, not contact details. */
  actorId?: string;
  actorRole?: string;
  bookingId?: string;
  conversationId?: string;
  /** A short machine-ish label: "rate_limited", "merchant_declined". */
  outcome?: string;
  /** Free text, scrubbed and truncated. Usually an error message. */
  reason?: string;
  /** Plain counts and flags. Never an amount tied to a named person. */
  count?: number;
  attempt?: number;
  durable?: boolean;
};

 type LogLevel = "info" | "warn" | "error";

/** Strip anything that reads like a person or a secret out of free text. */
export function scrubForLog(input: string): string {
  const scrubbed = input
    .replace(SECRETISH, "[secret]")
    .replace(EMAIL, "[email]")
    .replace(DIGIT_RUN, "[number]");
  return scrubbed.length > MAX_REASON ? `${scrubbed.slice(0, MAX_REASON)}…` : scrubbed;
}

/** A fresh correlation id. Callers may pass one through from an upstream hop. */
export function newRequestId(inbound?: string | null): string {
  // Only accept an inbound id that cannot itself be a payload: this value ends
  // up in a log line and in a response header.
  if (inbound && /^[A-Za-z0-9_-]{8,64}$/.test(inbound)) return inbound;
  return randomUUID();
}

/**
 * One line, one JSON object, on stdout.
 *
 * Single-line because a hosting console groups by line: a pretty-printed object
 * becomes twelve unrelated entries with eleven of them unsearchable.
 */
/**
 * Only free text is scrubbed. Identifiers are not, and that is deliberate:
 * a uuid is digits and hyphens, which is indistinguishable from a phone number
 * to a pattern, so scrubbing everything replaced some request ids with
 * "[number]" and destroyed the one thing the line exists to carry. Found by
 * running the suite repeatedly rather than once — it depends on the random id.
 *
 * This is safe because the type above admits no free-text field except `reason`:
 * every other field is an opaque identifier, a number or a flag we set.
 */
const FREE_TEXT: ReadonlySet<string> = new Set(["reason"]);

export function logEvent(level: LogLevel, event: string, fields: LogFields): void {
  const line: Record<string, unknown> = { level, event, at: new Date().toISOString() };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    line[key] = typeof value === "string" && FREE_TEXT.has(key) ? scrubForLog(value) : value;
  }
  // console.error for error so a provider that splits streams keeps them apart.
  const sink = level === "error" ? console.error : console.log;
  sink(JSON.stringify(line));
}

export function getErrorReason(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "unknown error";
}

/**
 * An error line that never carries the raw error object. A Prisma error repeats
 * the arguments it failed on (names, phone numbers, a customer's own words) and
 * a raw object prints all of it, so only the error's name, its code and a
 * scrubbed reason are written, after any ids the caller passes.
 */
export function logError(tag: string, err: unknown, ...context: Array<string | number | null | undefined>): void {
  const name = err instanceof Error ? err.name : typeof err;
  const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  console.error(tag, ...context.filter((c) => c !== undefined && c !== null), name, code, scrubForLog(getErrorReason(err)));
}
