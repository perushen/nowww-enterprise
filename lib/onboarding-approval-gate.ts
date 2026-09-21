import type { Uploads } from "@/lib/onboarding-uploads";

/**
 * Whether an application may be approved yet.
 *
 * The documents exist now, and without this they would be decorative: an
 * operator could still click Approve on an applicant who had uploaded nothing,
 * which is the exact state the whole upload path was built to end.
 *
 * It is a gate with a documented way past it rather than a wall. There are real
 * drivers and stores who signed up before uploads existed, and refusing to
 * approve any of them until they re-onboard would break a working pilot on the
 * day this deploys. So a missing document stops an approval by default, and an
 * operator who means to go ahead anyway has to say so and say why -- and that
 * lands in the approval note, where the next person to look can see it.
 *
 * The one thing it must never be is silent. An approval that quietly ignored a
 * missing licence would be worse than no gate at all, because it would look
 * like the gate had passed.
 */

/** Long enough to be a reason rather than a keystroke. */
export const MIN_OVERRIDE_REASON = 10;

/**
 * Written at the front of the approval note, in capitals, on purpose.
 *
 * The note is the audit trail -- there is no separate audit table for approvals
 * -- so the fact of an override has to survive in the one field that is kept,
 * and be impossible to miss in a list of notes.
 */
export const OVERRIDE_PREFIX = "APPROVED WITHOUT DOCUMENTS";

export type GateVerdict =
  | { allowed: true; note: string | null }
  | { allowed: false; reason: string; missingRequired: string[]; requiresOverride: boolean };

/**
 * Decide an approval.
 *
 * `uploads` null or undefined is treated as nothing uploaded, not as unknown:
 * failing open here would mean a query change silently disabling the gate.
 */
export function gateApproval(input: {
  uploads: Uploads | null | undefined;
  override: boolean;
  note: string;
}): GateVerdict {
  const missing = input.uploads?.missingRequired ?? [];
  const note = input.note.trim();

  if (missing.length === 0) return { allowed: true, note: note || null };

  if (!input.override) {
    return {
      allowed: false,
      requiresOverride: true,
      missingRequired: missing,
      reason: `${missing.length} required document${missing.length === 1 ? " has" : "s have"} not been uploaded: ${missing.join(", ")}.`,
    };
  }

  if (note.length < MIN_OVERRIDE_REASON) {
    return {
      allowed: false,
      // Not requiresOverride: the operator already asked to override. What is
      // missing is the reason, and saying so is the difference between a screen
      // that can be satisfied and one that looks broken.
      requiresOverride: false,
      missingRequired: missing,
      reason: `Approving without documents needs a reason of at least ${MIN_OVERRIDE_REASON} characters, which is kept on the account.`,
    };
  }

  return { allowed: true, note: `${OVERRIDE_PREFIX} (${missing.join(", ")}): ${note}` };
}
