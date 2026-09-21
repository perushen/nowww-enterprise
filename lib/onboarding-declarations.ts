import { DRIVER_DOC_CHECKLIST, MERCHANT_DOC_CHECKLIST } from "@/lib/onboarding";

/**
 * What an applicant said about themselves, read back for the person deciding.
 *
 * Registration files the onboarding form under
 * `User.address.onboarding.declarations` and notes, correctly, that supplied
 * checklists are "declarations, never approval or identity verification". The
 * approval queue then never selected them, so an operator approving a driver to
 * carry passengers had the applicant's name, phone and a vehicle string in front
 * of them and nothing else. They were clicking Approve on no evidence at all.
 *
 * This does not make the evidence better -- nothing is uploaded anywhere in this
 * codebase yet -- it makes it visible, and makes what it is unmistakable. Every
 * item returned carries `declared`, never `verified`, and the caller is expected
 * to render that distinction rather than a green tick.
 */

export type DeclaredItem = {
  id: string;
  label: string;
  required: boolean;
  /** The applicant ticked a box. Nobody has seen a document. */
  declared: boolean;
};

export type Declarations = {
  items: DeclaredItem[];
  /** Required items the applicant did not even claim to have. */
  missingRequired: string[];
  /** Whether a safety undertaking was accepted, where the form asks for one. */
  safetyAccepted: boolean | null;
  submittedAt: string | null;
  city: string | null;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Pull the declarations out of a User.address blob.
 *
 * Deliberately total: `address` is free-form JSON that has accumulated over
 * time, and an applicant whose blob is shaped unexpectedly must still appear in
 * the queue with everything marked undeclared, rather than breaking the page for
 * every other applicant behind them.
 */
export function readDeclarations(address: unknown, actor: "DRIVER" | "MERCHANT"): Declarations {
  const root = record(address);
  const onboarding = record(root.onboarding);
  const declared = record(onboarding.declarations);
  const documents = record(declared.documents);

  const checklist = actor === "DRIVER" ? DRIVER_DOC_CHECKLIST : MERCHANT_DOC_CHECKLIST;
  const items: DeclaredItem[] = checklist.map((entry) => ({
    id: entry.id,
    label: entry.label,
    required: entry.required,
    declared: documents[entry.id] === true,
  }));

  return {
    items,
    missingRequired: items.filter((i) => i.required && !i.declared).map((i) => i.label),
    safetyAccepted: typeof declared.safety === "boolean" ? declared.safety : null,
    submittedAt: typeof onboarding.submittedAt === "string" ? onboarding.submittedAt : null,
    city: typeof root.city === "string" ? root.city : null,
  };
}

/**
 * The single sentence every screen showing this must carry.
 *
 * Kept here rather than typed into a component so that it cannot drift into
 * something softer as the screen is edited.
 */
export const DECLARATION_NOTICE =
  "Declared by the applicant. No document has been uploaded, seen or checked by anyone.";
