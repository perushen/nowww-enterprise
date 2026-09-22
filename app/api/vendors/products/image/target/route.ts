import { prisma } from "@/lib/prisma";
import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import { ValidationError, readJsonObject } from "@/lib/validate";
import {
  ACCEPTED_IMAGE_TYPES, MAX_PRODUCT_IMAGE_BYTES, PRODUCT_IMAGES_BUCKET, ProductImageError,
  assertImageUpload, productImagePath,
} from "@/lib/product-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Where to put a photo the merchant is about to upload for one of their products.
 *
 * The path is issued here and never accepted from a client: its first segment is
 * what the bucket's insert policy checks, and its second is the product, which
 * is what stops one product's upload being attached to another. The file goes
 * from the browser straight to storage with the merchant's own session.
 */
async function _post(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to add photos.", 401);
  if (!requireRole(identity, ["VENDOR"])) return jsonError("Merchants only", 403);
  if (!identity.supabaseId) {
    // No auth.uid() to own the folder, so a path issued here could never be
    // written -- by the policy's own rule, not by ours.
    return jsonError("Photo upload needs a full account. Sign in again to continue.", 409);
  }

  const limited = await enforceShared(req, "documents", identity.userId);
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (err) {
    if (err instanceof ValidationError) return jsonError(err.message, err.status);
    throw err;
  }

  try {
    const contentType = assertImageUpload(body.contentType, body.sizeBytes);
    if (typeof body.productId !== "string") throw new ProductImageError("Choose a product.", 400);
    // Owned, not merely existing: another store's product id must not yield a path.
    const product = await prisma.product.findFirst({
      where: { id: body.productId, vendor: { userId: identity.userId } },
      select: { id: true },
    });
    if (!product) throw new ProductImageError("That product could not be found in your store.", 404);

    return jsonOk({
      bucket: PRODUCT_IMAGES_BUCKET,
      path: productImagePath(identity.supabaseId, product.id, contentType),
      maxBytes: MAX_PRODUCT_IMAGE_BYTES,
      accepted: ACCEPTED_IMAGE_TYPES,
    });
  } catch (err) {
    if (err instanceof ProductImageError) return jsonError(err.message, err.status);
    throw err;
  }
}

export const POST = observed("/api/vendors/products/image/target", _post);
