import { jsonError, jsonOk, getErrorMessage } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { resolveIdentity } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import { CUSTOMER_ID_CHECKLIST, DRIVER_DOC_CHECKLIST, MERCHANT_DOC_CHECKLIST } from "@/lib/onboarding";
import { UPLOAD_NOTICE } from "@/lib/onboarding-uploads";
import { SIGNED_URL_SECONDS, StorageError, storageForCaller } from "@/lib/storage/onboarding-bucket";

import { parseExpiryDate, isExpiringDriverDocumentKind } from "@/lib/document-expiry-contract";
import { evaluateDriverDocumentExpiry, expiryDocumentSelect } from "@/lib/driver-document-expiry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The documents behind one application, for the person deciding on it.
 *
 * The queue itself deliberately does not carry these. A link here is live for
 * two minutes and is minted per request, so a queue response cannot become a
 * page full of durable links to strangers' identity documents sitting in a
 * browser cache or a screenshot.
 *
 * Links are signed with the operator's own Supabase session, not with a
 * service-role key. That means `onboarding_docs_read_operator` -- a policy that
 * `npm run verify:rls` proves against a real PostgreSQL -- is what actually
 * permits the read. It also means an operator this platform trusts can still be
 * refused by the database if the two role systems disagree, which is a real
 * configuration fault and is reported as one rather than looking like an empty
 * queue.
 */

/** CUSTOMER is a person proving their identity for Control Room; `id` is then their user id. */
const ACTORS = { DRIVER: DRIVER_DOC_CHECKLIST, MERCHANT: MERCHANT_DOC_CHECKLIST, CUSTOMER: CUSTOMER_ID_CHECKLIST } as const;
type Actor = keyof typeof ACTORS;

/** Who to record as having been issued the link. */
async function operatorRef(req: Request, email?: string): Promise<string | null> {
  const identity = await resolveIdentity(req);
  if (identity?.role === "ADMIN") return identity.userId;
  if (!email) return null;
  const known = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return known?.id ?? email;
}

async function _get(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  const url = new URL(req.url);
  const actor = String(url.searchParams.get("actor") || "").toUpperCase() as Actor;
  const id = (url.searchParams.get("id") || "").trim();
  /**
   * One kind, when that is all the operator needs.
   *
   * Setting up a payout needs the bank letter and nothing else. Signing links to
   * somebody's ID and licence as a side effect of paying them is more of their
   * documents opened, and more marked as looked at, than the task called for.
   */
  const kind = (url.searchParams.get("kind") || "").trim().toLowerCase();
  if (!ACTORS[actor]) return jsonError("Ask for a DRIVER, a MERCHANT or a CUSTOMER.", 400);
  if (!id) return jsonError("Which application?", 400);
  if (kind && !ACTORS[actor].some((entry) => entry.id === kind)) {
    return jsonError("That is not a document this application asks for.", 400);
  }

  const limited = await enforceShared(req, "documents", session.email || "operator");
  if (limited) return limited;

  const applicant =
    actor === "DRIVER"
      ? await prisma.driver.findUnique({ where: { id }, select: { userId: true } })
      : actor === "MERCHANT"
        ? await prisma.vendor.findUnique({ where: { id }, select: { userId: true } })
        : await prisma.user.findUnique({ where: { id }, select: { id: true } }).then((u) => (u ? { userId: u.id } : null));
  if (!applicant) return jsonError("That application no longer exists.", 404);

  const rows = await prisma.onboardingDocument.findMany({
    where: { userId: applicant.userId, ...(kind ? { kind } : {}) },
    orderBy: { uploadedAt: "desc" },
    select: {
      ...expiryDocumentSelect, storagePath: true, contentType: true,
      sizeBytes: true, originalName: true, reviewedAt: true,
    },
  });

  let storage;
  try {
    storage = await storageForCaller(req);
  } catch (err) {
    if (err instanceof StorageError) return jsonError(err.message, err.status);
    throw err;
  }

  const labels = new Map(ACTORS[actor].map((entry) => [entry.id as string, entry.label as string]));
  const signed: string[] = [];
  const documents = await Promise.all(
    rows.map(async (row) => {
      const link = await storage.signedReadUrl(row.storagePath, SIGNED_URL_SECONDS);
      if (link) signed.push(row.id);
      return {
        id: row.id,
        kind: row.kind,
        label: labels.get(row.kind) ?? row.kind,
        contentType: row.contentType,
        sizeBytes: row.sizeBytes,
        originalName: row.originalName,
        uploadedAt: row.uploadedAt,
        /** Null when the database refused the read. Never a path. */
        url: link,
        expiresInSeconds: link ? SIGNED_URL_SECONDS : null,
        previouslyIssuedAt: row.reviewedAt,
        declaredExpiryDate: row.declaredExpiryDate,
        verifiedExpiryDate: row.verifiedExpiryDate,
        expiryDecision: row.expiryDecision,
        expiryReviewedAt: row.expiryReviewedAt,
        expiryReviewVersion: row.expiryReviewVersion,
      };
    }),
  );

  if (signed.length) {
    const by = await operatorRef(req, session.email);
    // Recorded when a link is issued, which is the closest thing this system can
    // observe. It is not proof anybody read the document, and nothing here calls
    // it that.
    await prisma.onboardingDocument.updateMany({
      where: { id: { in: signed } },
      data: { reviewedAt: new Date(), reviewedById: by },
    });
  }

  // Narrowed to one kind, "what is still missing" would be a lie about the rest
  // of the checklist, so it is only answered when the whole checklist was asked
  // for.
  const missing = kind
    ? []
    : ACTORS[actor]
        .filter((entry) => entry.required && !rows.some((row) => row.kind === entry.id))
        .map((entry) => entry.label);

  return jsonOk({
    documents,
    missingRequired: missing,
    /**
     * False when the storage policies refused this operator every link they
     * asked for. That is almost always one thing: this platform decides who is
     * an operator from ADMIN_EMAILS, and the bucket decides from
     * public.profiles.role, and the two have not been told the same thing.
     */
    operatorStorageReady: rows.length === 0 || signed.length > 0,
    remedy:
      rows.length > 0 && signed.length === 0
        ? "The database refused every link. This operator's row in public.profiles is not ADMIN, so onboarding_docs_read_operator does not match them."
        : null,
    // One sentence, defined next to the data so it cannot soften here.
    notice: UPLOAD_NOTICE,
  });
}

class ReviewConflict extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Explicit review is independent of issuing a private document URL. */
async function _post(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);
  const limited = await enforceShared(req, "documents", session.email || "operator");
  if (limited) return limited;
  const by = await operatorRef(req, session.email);
  if (!by) return jsonError("Sign in with an identifiable operator account to review a document.", 403);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonError("Send a JSON object.", 400);
    body = parsed as Record<string, unknown>;
  } catch { return jsonError("Invalid JSON", 400); }
  if (body.actor !== "DRIVER") return jsonError("Expiry reviews apply to DRIVER applications.", 400);
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const documentId = typeof body.documentId === "string" ? body.documentId.trim() : "";
  const decision = body.decision;
  const expectedVersion = body.expectedVersion;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!id || !documentId || (decision !== "VERIFIED" && decision !== "REJECTED") ||
      !Number.isSafeInteger(expectedVersion) || (expectedVersion as number) < 0) {
    return jsonError("Provide the driver, document, review decision and current review version.", 400);
  }
  if (reason.length < 10 || reason.length > 1000) return jsonError("Explain this review in 10 to 1000 characters.", 400);
  let date: string | null;
  try { date = parseExpiryDate(body.expiryDate); }
  catch (error) { return jsonError(getErrorMessage(error, "Invalid expiry date."), 400); }
  if (decision === "VERIFIED" && !date) return jsonError("Enter the expiry date printed on the document before verifying it.", 400);
  if (decision === "REJECTED" && date) return jsonError("A rejected review cannot verify an expiry date.", 400);

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Upload recording, approval and dispatch acceptance take this same row
      // lock. No new eligibility decision can interleave with this review.
      const driver = await tx.driver.findUnique({ where: { id }, select: { userId: true } });
      if (!driver) throw new ReviewConflict("That application no longer exists.", 404);
      const locked = await tx.driver.updateMany({ where: { id, userId: driver.userId }, data: { userId: driver.userId } });
      if (locked.count !== 1) throw new ReviewConflict("That application no longer exists.", 404);
      const document = await tx.onboardingDocument.findUnique({ where: { id: documentId }, select: { ...expiryDocumentSelect, userId: true } });
      if (!document || document.userId !== driver.userId) throw new ReviewConflict("That document does not belong to this application.", 404);
      if (!isExpiringDriverDocumentKind(document.kind)) throw new ReviewConflict("This document does not accept an expiry review.", 400);
      if (document.expiryReviewVersion !== expectedVersion) throw new ReviewConflict("This document has a newer review. Refresh before deciding again.", 409);
      const previous = await tx.onboardingDocument.findFirst({
        where: { userId: driver.userId, expiryReviewedAt: { not: null } },
        orderBy: { expiryReviewedAt: "desc" }, select: { expiryReviewedAt: true },
      });
      // Millisecond-monotonic across this driver's documents, even when two
      // reviews arrive in the same clock tick, so replacements have one order.
      const at = new Date(Math.max(Date.now(), (previous?.expiryReviewedAt?.getTime() ?? 0) + 1));
      const nextDate = date ? new Date(`${date}T00:00:00.000Z`) : null;
      const version = document.expiryReviewVersion + 1;
      const changed = await tx.onboardingDocument.updateMany({
        where: { id: documentId, userId: driver.userId, expiryReviewVersion: expectedVersion as number },
        data: { verifiedExpiryDate: nextDate, expiryDecision: decision, expiryReviewedAt: at, expiryReviewedById: by, expiryReviewVersion: version },
      });
      if (changed.count !== 1) throw new ReviewConflict("This document has a newer review. Refresh before deciding again.", 409);
      await tx.documentExpiryReview.create({ data: {
        documentId, actorId: by, decision, previousDate: document.verifiedExpiryDate,
        nextDate, reason, version, at,
      } });
      const rows = await tx.onboardingDocument.findMany({ where: { userId: driver.userId }, select: expiryDocumentSelect });
      return { reviewed: true, documentId, expiryDecision: decision, verifiedExpiryDate: nextDate,
        expiryReviewedAt: at, expiryReviewVersion: version, documentExpiry: evaluateDriverDocumentExpiry(rows, at) };
    });
    return jsonOk(result);
  } catch (error) {
    if (error instanceof ReviewConflict) return jsonError(error.message, error.status);
    throw error;
  }
}

export const POST = observed("/api/admin/approvals/documents", _post);
export const GET = observed("/api/admin/approvals/documents", _get);
