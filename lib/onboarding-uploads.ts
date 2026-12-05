import { DRIVER_DOC_CHECKLIST, MERCHANT_DOC_CHECKLIST } from "@/lib/onboarding";

/**
 * What the applicant actually sent, read back for the person deciding.
 *
 * The sibling of lib/onboarding-declarations.ts, and the distinction between
 * the two is the whole point of this file. A declaration is a box the applicant
 * ticked about themselves. An upload is a file that exists. An operator looking
 * at a queue must be able to tell those apart without reading the code, so they
 * are two separately named shapes rather than one list with a flag.
 *
 * Nothing here says a document is valid. Nobody has checked it against Home
 * Affairs, the NaTIS register or CIPC, and `UPLOAD_NOTICE` says so on every
 * screen that renders this.
 */

export type UploadedItem = {
  id: string;
  label: string;
  required: boolean;
  /** A file exists in the private bucket for this checklist item. */
  uploaded: boolean;
  /** When the most recent one arrived. */
  uploadedAt: string | null;
};

export type Uploads = {
  items: UploadedItem[];
  /** Required items with no file at all. */
  missingRequired: string[];
  /** How many of the required items have something. */
  requiredUploaded: number;
  requiredTotal: number;
};

/**
 * Deliberately total, like readDeclarations: a null relation, an empty array or
 * a row whose kind is not on this checklist must not take the queue down for
 * every applicant behind it.
 */
export function readUploads(
  documents: Array<{ kind: string; uploadedAt: Date | string }> | null | undefined,
  actor: "DRIVER" | "MERCHANT",
): Uploads {
  const rows = Array.isArray(documents) ? documents : [];
  const newest = new Map<string, number>();
  for (const row of rows) {
    if (typeof row?.kind !== "string") continue;
    const at = new Date(row.uploadedAt).getTime();
    if (!Number.isFinite(at)) continue;
    const seen = newest.get(row.kind);
    if (seen === undefined || at > seen) newest.set(row.kind, at);
  }

  const checklist = actor === "DRIVER" ? DRIVER_DOC_CHECKLIST : MERCHANT_DOC_CHECKLIST;
  const items: UploadedItem[] = checklist.map((entry) => {
    const at = newest.get(entry.id);
    return {
      id: entry.id,
      label: entry.label,
      required: entry.required,
      uploaded: at !== undefined,
      uploadedAt: at === undefined ? null : new Date(at).toISOString(),
    };
  });

  const required = items.filter((i) => i.required);
  return {
    items,
    missingRequired: required.filter((i) => !i.uploaded).map((i) => i.label),
    requiredUploaded: required.filter((i) => i.uploaded).length,
    requiredTotal: required.length,
  };
}

/**
 * The sentence every screen showing uploads must carry.
 *
 * Kept here, next to the data, for the same reason DECLARATION_NOTICE is: so it
 * cannot drift into something softer as a component is edited.
 */
export const UPLOAD_NOTICE =
  "An uploaded document is what the applicant sent. It has not been checked against Home Affairs, NaTIS or CIPC.";
