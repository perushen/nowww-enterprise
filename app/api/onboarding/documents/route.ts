import { jsonCreated, jsonError, jsonOk, getErrorMessage } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import { CUSTOMER_ID_CHECKLIST, DRIVER_DOC_CHECKLIST, MERCHANT_DOC_CHECKLIST } from "@/lib/onboarding";
import {
  ACCEPTED_CONTENT_TYPES,
  DocumentError,
  MAX_DOCUMENT_BYTES,
  assertReportedUpload,
  displayName,
} from "@/lib/onboarding-documents";
import { ONBOARDING_BUCKET, StorageError, storageForCaller } from "@/lib/storage/onboarding-bucket";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * An applicant's own documents: what they have uploaded, and what is still asked
 * for.
 *
 * The storage paths are deliberately not returned. The applicant does not need
 * them -- they upload to a path this server issues and read through a link this
 * server signs -- and a list endpoint that hands out object paths is a list
 * endpoint somebody will eventually iterate.
 */
/**
 * A customer's checklist is the identity check Control Room needs
 * (docs/CONTROL_ROOM.md): an ID and a selfie holding it. Everyone else is an
 * applicant driver or store.
 */
function checklistFor(role: "DRIVER" | "VENDOR" | "USER") {
  return role === "DRIVER" ? DRIVER_DOC_CHECKLIST : role === "VENDOR" ? MERCHANT_DOC_CHECKLIST : CUSTOMER_ID_CHECKLIST;
}

async function _get(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to see your documents.", 401);
  if (identity.role !== "DRIVER" && identity.role !== "VENDOR" && identity.role !== "USER") {
    return jsonError("This account does not upload documents.", 403);
  }

  const rows = await prisma.onboardingDocument.findMany({
    where: { userId: identity.userId },
    orderBy: { uploadedAt: "desc" },
    select: {
      id: true, kind: true, contentType: true, sizeBytes: true,
      originalName: true, uploadedAt: true, reviewedAt: true,
    },
  });

  // Newest per kind. A re-upload never replaces the earlier object -- that is
  // evidence an operator may already have looked at -- so the earlier rows stay
  // and this decides which one the checklist counts.
  const newest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!newest.has(row.kind)) newest.set(row.kind, row);

  const checklist = checklistFor(identity.role).map((entry) => {
    const uploaded = newest.get(entry.id);
    return {
      id: entry.id,
      label: entry.label,
      required: entry.required,
      uploaded: Boolean(uploaded),
      uploadedAt: uploaded?.uploadedAt ?? null,
      originalName: uploaded?.originalName ?? null,
      /**
       * A signed link was issued to an operator for this document. It is the
       * closest thing this system can observe to "somebody looked", and it is
       * named for what happened rather than for what we hope it means.
       */
      linkIssuedAt: uploaded?.reviewedAt ?? null,
    };
  });

  return jsonOk({
    documents: rows.map((r) => ({
      id: r.id, kind: r.kind, contentType: r.contentType, sizeBytes: r.sizeBytes,
      originalName: r.originalName, uploadedAt: r.uploadedAt,
    })),
    checklist,
    outstanding: checklist.filter((c) => c.required && !c.uploaded).map((c) => c.label),
    // Sent rather than hard-coded in the picker, so the file types a person is
    // offered cannot drift from the ones the server and the bucket accept.
    accept: ACCEPTED_CONTENT_TYPES,
    maxBytes: MAX_DOCUMENT_BYTES,
    bucket: ONBOARDING_BUCKET,
  });
}

/**
 * Record an upload that has already happened.
 *
 * The client reports the path this server issued it. Three things are checked
 * before a row exists, and all three matter:
 *
 *   - the path belongs to this caller, with the separator required, so an
 *     applicant whose id prefixes another's cannot claim their documents;
 *   - the reported kind and content type agree with the path itself, so the
 *     report has to be about the upload rather than merely accompany it;
 *   - storage actually holds the object, read back as this caller. Without this
 *     an applicant could complete their checklist by reporting uploads they
 *     never made, and an operator would open a queue of nothing.
 */
async function _post(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to upload your documents.", 401);
  if (identity.role !== "DRIVER" && identity.role !== "VENDOR" && identity.role !== "USER") {
    return jsonError("This account does not upload documents.", 403);
  }
  if (!identity.supabaseId) {
    return jsonError("Document upload needs a full account. Sign in again to continue.", 409);
  }

  const limited = await enforceShared(req, "documents", identity.userId);
  if (limited) return limited;

  let body: {
    kind?: unknown; contentType?: unknown; sizeBytes?: unknown;
    storagePath?: unknown; originalName?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // null and [] are valid JSON: req.json() returns them and the catch
  // above never runs, so a property access on one is an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  let checked;
  try {
    checked = assertReportedUpload({
      ownerId: identity.supabaseId,
      role: identity.role,
      kind: body.kind,
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
      storagePath: body.storagePath,
    });
  } catch (err) {
    if (err instanceof DocumentError) return jsonError(err.message, err.status);
    return jsonError(getErrorMessage(err, "That upload could not be recorded."), 400);
  }

  const storagePath = `${checked.ownerId}/${checked.kind}/${checked.fileName}`;

  try {
    const storage = await storageForCaller(req);
    if (!(await storage.exists(storagePath))) {
      return jsonError("That file did not arrive. Try uploading it again.", 409);
    }
  } catch (err) {
    if (err instanceof StorageError) return jsonError(err.message, err.status);
    throw err;
  }

  // Idempotent on the path: a client that retries the report after a timeout
  // gets the same row rather than a second one for one object.
  const existing = await prisma.onboardingDocument.findUnique({
    where: { storagePath },
    select: { id: true, userId: true, kind: true, uploadedAt: true },
  });
  if (existing) {
    if (existing.userId !== identity.userId) {
      return jsonError("That upload could not be matched to this application. Try uploading it again.", 409);
    }
    return jsonOk({ document: { id: existing.id, kind: existing.kind, uploadedAt: existing.uploadedAt }, recorded: "already" });
  }

  const document = await prisma.onboardingDocument.create({
    data: {
      userId: identity.userId,
      kind: checked.kind,
      storagePath,
      contentType: checked.contentType,
      sizeBytes: checked.sizeBytes,
      originalName: displayName(body.originalName),
    },
    select: { id: true, kind: true, uploadedAt: true },
  });

  return jsonCreated({ document, recorded: "new" });
}

export const GET = observed("/api/onboarding/documents", _get);
export const POST = observed("/api/onboarding/documents", _post);
