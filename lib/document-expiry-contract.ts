/** Shared browser/server contract. Dates are printed calendar dates, never instants. */
export const REQUIRED_DRIVER_EXPIRY_KINDS = ["license", "registration"] as const;
export const EXPIRING_DRIVER_DOCUMENT_KINDS = ["license", "registration", "pdp"] as const;
export type ExpiringDriverDocumentKind = (typeof EXPIRING_DRIVER_DOCUMENT_KINDS)[number];
export type DriverDocumentExpiryState = "CURRENT" | "EXPIRED" | "REJECTED" | "PENDING" | "MISSING";
export type DocumentExpiryDecision = "VERIFIED" | "REJECTED";
export type DriverDocumentExpiryItem = {
  kind: ExpiringDriverDocumentKind;
  state: DriverDocumentExpiryState;
  documentId: string | null;
  declaredExpiryDate: string | null;
  verifiedExpiryDate: string | null;
  expiryReviewedAt: string | null;
  expiryDecision: DocumentExpiryDecision | null;
  expiryReviewVersion: number;
  pendingReplacement: boolean;
};
export type DriverDocumentExpirySummary = {
  state: DriverDocumentExpiryState;
  canReceiveNewJobs: boolean;
  reason: string;
  documents: DriverDocumentExpiryItem[];
  nextExpiryDate: string | null;
  verificationRequired: boolean;
};

/** Strict YYYY-MM-DD with a real Gregorian date. Empty optional fields are absent. */
export function parseExpiryDate(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Enter the printed expiry date as YYYY-MM-DD.");
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error("Enter a valid printed expiry date.");
  }
  return value;
}

export function isExpiringDriverDocumentKind(kind: string): kind is ExpiringDriverDocumentKind {
  return (EXPIRING_DRIVER_DOCUMENT_KINDS as readonly string[]).includes(kind);
}
