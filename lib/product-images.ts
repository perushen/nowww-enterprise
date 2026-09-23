import { randomUUID } from "node:crypto";

/**
 * Where a merchant's product photos live, and what may be one.
 *
 * WHY THIS EXISTS AT ALL. `Product.imageUrl` was written only by seed scripts,
 * so a real merchant's shop had no pictures. Accepting a typed URL would have
 * been one line and the wrong line: every customer's browser would fetch
 * whatever the merchant pointed it at -- a tracking pixel, a host that later
 * serves something else. So the application never accepts a URL from a
 * merchant. It accepts an upload into storage NOWWW controls, checks the
 * object is really there and really theirs, and writes an imageUrl it built
 * itself. validateProduct still refuses `imageUrl` outright.
 *
 * The storage rules are in supabase/migrations/005_product_images_storage.sql
 * and are proven against a real PostgreSQL by scripts/verify-rls.mts. This file
 * is the application's half: the path it issues and the path it will accept.
 *
 * THE PATH IS DERIVED, NEVER SUPPLIED -- `<supabase auth uid>/<product id>/
 * <uuid>.<ext>` -- exactly as for identity documents, because the first segment
 * is what the insert policy checks. The product id in the path is what stops a
 * photo uploaded for one product being attached to another by replaying it.
 */

export const PRODUCT_IMAGES_BUCKET = "product-images";

/**
 * JPEG, PNG and WebP. No SVG (it can carry script, and every customer renders
 * it) and no HEIC (browsers cannot display it). The merchant page re-encodes
 * every photo to one of these before upload, which is also what removes the
 * location a phone writes into a photo -- see app/merchant/page.tsx.
 */
const ALLOWED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const ACCEPTED_IMAGE_TYPES: readonly string[] = Object.keys(ALLOWED);

/** The same ceiling the bucket enforces. A re-encoded 1200px photo is ~200KB. */
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;

export class ProductImageError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "ProductImageError";
  }
}

/** Supabase auth ids are uuids and product ids are cuids; nothing else shapes a path. */
const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

export function assertImageUpload(contentType: unknown, sizeBytes: unknown): string {
  if (typeof contentType !== "string" || !ALLOWED[contentType]) {
    throw new ProductImageError("Upload a JPEG, PNG or WebP photo.");
  }
  if (typeof sizeBytes !== "number" || !Number.isInteger(sizeBytes) || sizeBytes < 1) {
    throw new ProductImageError("That photo is empty.");
  }
  if (sizeBytes > MAX_PRODUCT_IMAGE_BYTES) {
    throw new ProductImageError(`Keep photos under ${MAX_PRODUCT_IMAGE_BYTES / 1024 / 1024}MB.`);
  }
  return contentType;
}

export function productImagePath(ownerId: string, productId: string, contentType: string): string {
  if (!SAFE_SEGMENT.test(ownerId)) throw new ProductImageError("That account cannot upload photos.", 409);
  if (!SAFE_SEGMENT.test(productId)) throw new ProductImageError("That product could not be found.", 404);
  const extension = ALLOWED[contentType];
  if (!extension) throw new ProductImageError("Upload a JPEG, PNG or WebP photo.");
  return `${ownerId}/${productId}/${randomUUID()}.${extension}`;
}

/**
 * Whether a path is one this application would have issued, to this owner, for
 * this product. Exact shape, not a prefix test: "abc/" is a prefix of
 * "abc/../def/", and a looser check is how a path escapes its folder.
 */
export function isOwnProductImagePath(path: unknown, ownerId: string, productId: string): path is string {
  if (typeof path !== "string" || !SAFE_SEGMENT.test(ownerId) || !SAFE_SEGMENT.test(productId)) return false;
  const shape = /^([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{1,64})\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
  const match = shape.exec(path);
  return Boolean(match && match[1] === ownerId && match[2] === productId);
}

/**
 * The URL a customer's browser loads. Built here from configuration and a
 * checked path -- never taken from a request -- so it can only ever point at
 * this project's own public bucket.
 */
export function publicProductImageUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "");
  if (!base) throw new ProductImageError("Photo upload is not configured on this deployment.", 503);
  return `${base}/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/${path}`;
}
