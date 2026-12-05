import { randomUUID } from "node:crypto";
import { CUSTOMER_ID_CHECKLIST, DRIVER_DOC_CHECKLIST, MERCHANT_DOC_CHECKLIST } from "@/lib/onboarding";

/**
 * Where an applicant's documents live, and what may be one.
 *
 * The rules here are the whole security surface of document upload, so they are
 * in one file with tests rather than spread across a route and a component.
 *
 * THE PATH IS DERIVED, NEVER SUPPLIED. It always begins with the owner's id, so
 * that one storage policy can express "your own documents only" as a prefix
 * match. A client that could choose its own path could write into somebody
 * else's prefix, and the checklist of an approved driver is exactly the thing
 * worth overwriting. Nothing a caller sends reaches the path -- not the
 * filename, not the kind as typed, not an extension.
 */

 const DOCUMENT_KINDS = {
  DRIVER: DRIVER_DOC_CHECKLIST.map((d) => d.id) as readonly string[],
  MERCHANT: MERCHANT_DOC_CHECKLIST.map((d) => d.id) as readonly string[],
  CUSTOMER: CUSTOMER_ID_CHECKLIST.map((d) => d.id) as readonly string[],
} as const;

/** Who uploads documents: an applicant driver or store, or a customer proving their identity. */
export type DocumentRole = "DRIVER" | "VENDOR" | "USER";

/**
 * What a document may be.
 *
 * Images and PDF only. SVG is deliberately absent although it is an image: it
 * is a document that can carry script, and an operator opening one from a
 * signed URL would be running an applicant's code. HEIC is included because
 * that is what an iPhone produces by default and refusing it would refuse most
 * of the applicants.
 */
const ALLOWED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
};

/**
 * The same list, for a file picker's `accept`.
 *
 * Handed to the browser by the API rather than imported by the component: this
 * module reads node:crypto, so importing it into client code would break the
 * browser build, and duplicating the list in a component is how a picker ends up
 * offering a type the server refuses.
 */
export const ACCEPTED_CONTENT_TYPES: readonly string[] = Object.keys(ALLOWED);

/** A phone photo of an ID is a couple of megabytes. Ten is generous. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export class DocumentError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "DocumentError";
  }
}

 function allowedKinds(role: DocumentRole): readonly string[] {
  return role === "DRIVER" ? DOCUMENT_KINDS.DRIVER : role === "VENDOR" ? DOCUMENT_KINDS.MERCHANT : DOCUMENT_KINDS.CUSTOMER;
}

export function assertKind(role: DocumentRole, kind: unknown): string {
  const kinds = allowedKinds(role);
  if (typeof kind !== "string" || !kinds.includes(kind)) {
    throw new DocumentError(`That is not a document this application asks for.`);
  }
  return kind;
}

export function assertContentType(contentType: unknown): string {
  if (typeof contentType !== "string" || !ALLOWED[contentType]) {
    throw new DocumentError("Upload a photo or a PDF. Other file types are not accepted.");
  }
  return contentType;
}

export function assertSize(sizeBytes: unknown): number {
  if (!Number.isInteger(sizeBytes) || (sizeBytes as number) <= 0) {
    throw new DocumentError("That file could not be read.");
  }
  if ((sizeBytes as number) > MAX_DOCUMENT_BYTES) {
    throw new DocumentError(`That file is larger than ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)}MB.`);
  }
  return sizeBytes as number;
}

/**
 * The path this upload will occupy.
 *
 * `<ownerId>/<kind>/<uuid>.<ext>`. The extension comes from the content type
 * rather than the filename, because a filename is the applicant's to choose and
 * "id.pdf.exe" should not become an executable extension. The uuid means a
 * second upload of the same kind never overwrites the first: an applicant who
 * re-uploads leaves both, and the operator sees the newest.
 */
export function storagePathFor(ownerId: string, kind: string, contentType: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(ownerId)) {
    // Owner ids are cuids. Anything else is not one and must not shape a path.
    throw new DocumentError("That account cannot upload documents.");
  }
  const extension = ALLOWED[contentType];
  if (!extension) throw new DocumentError("Upload a photo or a PDF. Other file types are not accepted.");
  if (!/^[a-z]{2,20}$/.test(kind)) throw new DocumentError("That is not a document this application asks for.");
  return `${ownerId}/${kind}/${randomUUID()}.${extension}`;
}

/**
 * Whether a path belongs to an owner.
 *
 * Used on the way back in, when a client reports what it uploaded. Prefix
 * matching alone is not enough: "abc" is a prefix of "abcd", so an owner whose
 * id prefixes another's could claim their documents. The separator is required.
 */
export function pathBelongsTo(ownerId: string, storagePath: unknown): boolean {
  if (typeof storagePath !== "string" || !storagePath) return false;
  if (storagePath.includes("..") || storagePath.startsWith("/")) return false;
  return storagePath.startsWith(`${ownerId}/`);
}

/** A filename shown to an operator, stripped of anything that is not one. */
export function displayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/[/\\]/g, " ").trim();
  return cleaned ? cleaned.slice(0, 120) : null;
}

 type ParsedPath = {
  ownerId: string;
  kind: string;
  fileName: string;
  extension: string;
};

/**
 * Read a path back apart.
 *
 * The client reports what it uploaded, and the server issued that path a moment
 * earlier -- but nothing stops a client reporting a different one. Rather than
 * trusting the reported `kind` and `contentType` fields alongside the path, they
 * are checked against the path itself, which is the thing storage actually holds.
 * A mismatch means the report is not about the upload.
 */
 function parseStoragePath(raw: unknown): ParsedPath | null {
  if (typeof raw !== "string" || !raw || raw.includes("..") || raw.startsWith("/")) return null;
  const parts = raw.split("/");
  if (parts.length !== 3) return null;
  const [ownerId, kind, fileName] = parts;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(ownerId)) return null;
  if (!/^[a-z]{2,20}$/.test(kind)) return null;
  const match = /^([0-9a-f-]{36})\.([a-z0-9]{2,5})$/.exec(fileName);
  if (!match) return null;
  return { ownerId, kind, fileName, extension: match[2] };
}

/**
 * Everything that must be true about a reported upload, in one place.
 *
 * Returns the parsed path so a caller cannot accept the checks and then use the
 * raw string it was handed. Throws a DocumentError, whose message is written for
 * the applicant reading it.
 */
export function assertReportedUpload(input: {
  ownerId: string;
  role: DocumentRole;
  kind: unknown;
  contentType: unknown;
  sizeBytes: unknown;
  storagePath: unknown;
}): ParsedPath & { contentType: string; sizeBytes: number } {
  const kind = assertKind(input.role, input.kind);
  const contentType = assertContentType(input.contentType);
  const sizeBytes = assertSize(input.sizeBytes);

  const parsed = parseStoragePath(input.storagePath);
  // One message for every shape of wrongness. Telling a caller which part of a
  // path it got wrong is telling it how to construct a better guess.
  const wrong = new DocumentError("That upload could not be matched to this application. Try uploading it again.");
  if (!parsed) throw wrong;
  if (!pathBelongsTo(input.ownerId, input.storagePath)) throw wrong;
  if (parsed.kind !== kind) throw wrong;
  if (parsed.extension !== ALLOWED[contentType]) throw wrong;

  return { ...parsed, contentType, sizeBytes };
}
