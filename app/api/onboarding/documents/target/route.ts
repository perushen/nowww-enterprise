import { jsonError, jsonOk, getErrorMessage } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { resolveIdentity } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import {
  DocumentError,
  MAX_DOCUMENT_BYTES,
  assertContentType,
  assertKind,
  assertSize,
  storagePathFor,
} from "@/lib/onboarding-documents";
import { ONBOARDING_BUCKET } from "@/lib/storage/onboarding-bucket";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Where to put a document the applicant is about to upload.
 *
 * The path is issued here and never accepted from a client, because it is the
 * only thing the bucket's policies have to go on: they express "your own
 * documents only" as a prefix match on the first path segment. A client that
 * could choose its own path could write into another applicant's prefix, and an
 * approved driver's licence is exactly the thing worth overwriting.
 *
 * The file itself does not pass through this server. The browser uploads it
 * straight to storage with the applicant's own session, so the bucket's insert
 * policy is what authorises the write, and a 10MB phone photo never occupies a
 * serverless function's memory or its request limit.
 */
async function _post(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to upload your documents.", 401);
  if (identity.role !== "DRIVER" && identity.role !== "VENDOR" && identity.role !== "USER") {
    return jsonError("This account does not upload documents.", 403);
  }
  if (!identity.supabaseId) {
    // Demo mode, or an account created before the auth service knew it. Either
    // way there is no auth.uid() to own the folder, so a path issued here would
    // be one nobody -- including its owner -- could read back.
    return jsonError("Document upload needs a full account. Sign in again to continue.", 409);
  }

  const limited = await enforceShared(req, "documents", identity.userId);
  if (limited) return limited;

  let body: { kind?: unknown; contentType?: unknown; sizeBytes?: unknown };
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

  try {
    const kind = assertKind(identity.role, body.kind);
    const contentType = assertContentType(body.contentType);
    assertSize(body.sizeBytes);
    return jsonOk({
      bucket: ONBOARDING_BUCKET,
      storagePath: storagePathFor(identity.supabaseId, kind, contentType),
      maxBytes: MAX_DOCUMENT_BYTES,
    });
  } catch (err) {
    if (err instanceof DocumentError) return jsonError(err.message, err.status);
    return jsonError(getErrorMessage(err, "That upload could not be prepared."), 400);
  }
}

export const POST = observed("/api/onboarding/documents/target", _post);
