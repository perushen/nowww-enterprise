import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import {
  EXPIRING_DRIVER_DOCUMENT_KINDS,
  REQUIRED_DRIVER_EXPIRY_KINDS,
  parseExpiryDate,
  type DriverDocumentExpirySummary,
  type DriverDocumentExpiryItem,
} from "@/lib/document-expiry-contract";

export const expiryDocumentSelect = {
  id: true, kind: true, uploadedAt: true, declaredExpiryDate: true,
  verifiedExpiryDate: true, expiryDecision: true, expiryReviewedAt: true,
  expiryReviewVersion: true,
} as const;

type ExpiryRow = {
  id: string; kind: string; uploadedAt: Date | string;
  declaredExpiryDate?: Date | string | null; verifiedExpiryDate?: Date | string | null;
  expiryDecision?: string | null; expiryReviewedAt?: Date | string | null;
  expiryReviewVersion?: number;
};
function dateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return parseExpiryDate(value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10));
}
function instant(value: Date | string): number { return new Date(value).getTime(); }

/**
 * Engineering policy: valid through the printed date, inclusive, using the
 * Africa/Johannesburg calendar. This is an operator document review, not a
 * licensing-register check. A pending upload cannot replace an explicit review.
 */
export function evaluateDriverDocumentExpiry(
  rows: readonly ExpiryRow[], now = new Date(),
  requireVerified = process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED === "true",
): DriverDocumentExpirySummary {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const documents: DriverDocumentExpiryItem[] = EXPIRING_DRIVER_DOCUMENT_KINDS.map((kind) => {
    const candidates = rows.filter((row) => row.kind === kind).sort((a, b) =>
      instant(b.uploadedAt) - instant(a.uploadedAt) || b.id.localeCompare(a.id));
    const reviewed = candidates.filter((row) => row.expiryReviewedAt &&
      (row.expiryDecision === "VERIFIED" || row.expiryDecision === "REJECTED"))
      .sort((a, b) => instant(b.expiryReviewedAt!) - instant(a.expiryReviewedAt!) ||
        (b.expiryReviewVersion ?? 0) - (a.expiryReviewVersion ?? 0) || b.id.localeCompare(a.id));
    // A later unreviewed upload is not evidence that a previously declared
    // expired document was replaced. Only an explicit operator review can
    // clear that adverse fact, including when the legacy compatibility flag
    // permits other unknown dates.
    const expiredDeclaration = candidates.find((candidate) => {
      const date = dateOnly(candidate.declaredExpiryDate);
      return date !== null && date < today;
    });
    const row = reviewed[0] ?? expiredDeclaration ?? candidates[0];
    const declaredExpiryDate = dateOnly(row?.declaredExpiryDate);
    const verifiedExpiryDate = dateOnly(row?.verifiedExpiryDate);
    const expiryDecision = row?.expiryDecision === "VERIFIED" || row?.expiryDecision === "REJECTED" ? row.expiryDecision : null;
    const explicitReview = Boolean(row?.expiryReviewedAt && expiryDecision);
    const knownDate = explicitReview && expiryDecision === "VERIFIED" ? verifiedExpiryDate : declaredExpiryDate;
    const state = !row ? "MISSING" : explicitReview && expiryDecision === "REJECTED" ? "REJECTED" :
      knownDate && knownDate < today ? "EXPIRED" : explicitReview && expiryDecision === "VERIFIED" && verifiedExpiryDate ? "CURRENT" : "PENDING";
    return {
      kind, state, documentId: row?.id ?? null, declaredExpiryDate, verifiedExpiryDate,
      expiryReviewedAt: row?.expiryReviewedAt ? new Date(row.expiryReviewedAt).toISOString() : null,
      expiryDecision, expiryReviewVersion: row?.expiryReviewVersion ?? 0,
      pendingReplacement: Boolean(row && candidates.some((candidate) => candidate.id !== row.id &&
        !candidate.expiryReviewedAt && instant(candidate.uploadedAt) >= instant(row.uploadedAt))),
    };
  });
  const required = documents.filter((item) => (REQUIRED_DRIVER_EXPIRY_KINDS as readonly string[]).includes(item.kind));
  const state = required.some((item) => item.state === "REJECTED") ? "REJECTED" :
    required.some((item) => item.state === "EXPIRED") ? "EXPIRED" :
    required.every((item) => item.state === "CURRENT") ? "CURRENT" :
    required.some((item) => item.state === "MISSING") ? "MISSING" : "PENDING";
  const canReceiveNewJobs = state !== "EXPIRED" && state !== "REJECTED" && (!requireVerified || state === "CURRENT");
  const dates = required.map((item) => item.verifiedExpiryDate ?? item.declaredExpiryDate).filter((date): date is string => Boolean(date)).sort();
  const reason = state === "CURRENT" ? "Required document expiry dates have been reviewed and are current." :
    state === "EXPIRED" ? "A required driving document has expired. Ask an operator to review a replacement before receiving new jobs." :
    state === "REJECTED" ? "A required driving document expiry review was rejected. Ask an operator to review a replacement before receiving new jobs." :
    requireVerified ? "Required document expiry dates still need operator review before receiving new jobs." :
    "Document expiry dates have not all been verified. Existing approval requirements still apply.";
  return { state, canReceiveNewJobs, reason, documents, nextExpiryDate: dates[0] ?? null, verificationRequired: requireVerified };
}

type ExpiryDb = Pick<Prisma.TransactionClient, "onboardingDocument">;
export async function readDriverDocumentExpiry(userId: string, db: ExpiryDb = prisma, now = new Date()) {
  const rows = await db.onboardingDocument.findMany({
    where: { userId, kind: { in: [...EXPIRING_DRIVER_DOCUMENT_KINDS] } }, select: expiryDocumentSelect,
  });
  return evaluateDriverDocumentExpiry(rows, now);
}
export class DriverDocumentExpiryError extends Error {
  readonly status = 403;
  constructor(readonly summary: DriverDocumentExpirySummary) { super(summary.reason); this.name = "DriverDocumentExpiryError"; }
}
export async function assertDriverDocumentEligibility(userId: string, db: ExpiryDb = prisma, now = new Date()) {
  const summary = await readDriverDocumentExpiry(userId, db, now);
  if (!summary.canReceiveNewJobs) throw new DriverDocumentExpiryError(summary);
  return summary;
}
