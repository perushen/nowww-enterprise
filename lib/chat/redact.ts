/**
 * Take contact details out of a message before it is stored.
 *
 * The point of carrying the message is that neither side has to hand over a
 * permanent way to be contacted. A number typed into the box defeats that, and
 * the person typing it rarely means any harm — they are used to apps where the
 * only way to sort something out is to phone. So the number is removed and the
 * sender is told, rather than the message being refused or quietly delivered
 * with the number in it.
 *
 * This runs on the way in, so what is stored is what was shown. A redaction
 * applied on the way out would leave the real number sitting in the database
 * and in every backup of it.
 */

/** Digits in the longest number worth treating as a phone number. */
const MAX_PHONE_DIGITS = 15;
/** Digits in the shortest. A South African mobile number has ten. */
const MIN_PHONE_DIGITS = 9;

const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\b/g;

/**
 * Digit runs long enough to dial, however they are spaced.
 *
 * Deliberately not anchored to South African formats: a driver may be given a
 * foreign number, and "oh-eight-two" tricks are not worth chasing — the honest
 * ones are caught, and the rest is what reporting and the audit trail are for.
 */
const DIALABLE = /\+?\d[\d\s().‐-―-]{6,}\d/g;

export const REDACTED = "[contact removed]";

export type Redaction = { body: string; redacted: boolean };

/** Remove emails and dialable numbers, reporting whether anything was taken out. */
export function redactContactDetails(input: string): Redaction {
  let redacted = false;

  let body = input.replace(EMAIL, () => {
    redacted = true;
    return REDACTED;
  });

  body = body.replace(DIALABLE, (match) => {
    const digits = match.replace(/\D/g, "").length;
    // A street number, a flat number, an amount or a quantity is none of our
    // business. Only a run long enough to actually dial is removed.
    if (digits < MIN_PHONE_DIGITS || digits > MAX_PHONE_DIGITS) return match;
    redacted = true;
    return REDACTED;
  });

  return { body, redacted };
}

/**
 * Prepare what someone typed for storage.
 *
 * Trims, collapses the runs of blank lines that a long-press paste produces,
 * enforces the length limit and redacts. Returns null when nothing is left,
 * so an empty message is never stored.
 */
export function prepareMessage(input: unknown, maxLength: number): Redaction | null {
  if (typeof input !== "string") return null;
  const trimmed = input.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  const { body, redacted } = redactContactDetails(trimmed);
  return body.trim() ? { body: body.trim(), redacted } : null;
}
