import { prisma } from "@/lib/prisma";
import { jsonError, jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import { ProductImageError, isOwnProductImagePath, publicProductImageUrl } from "@/lib/product-images";
import { productImageStorage } from "@/lib/storage/product-images-bucket";
import { ValidationError, readJsonObject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Attach an uploaded photo to a product, or take it off.
 *
 * Attaching checks three things before anything is written, in the order that
 * gives the clearest answer: the product is this merchant's, the path is exactly
 * one this application would have issued to this merchant for this product, and
 * the object is really in storage. Only then is imageUrl set -- to a URL built
 * here, for this project's own bucket. Nothing the client sends becomes a URL.
 */
async function merchant(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return { error: jsonError("Sign in to manage photos.", 401) };
  if (!requireRole(identity, ["VENDOR"])) return { error: jsonError("Merchants only", 403) };
  if (!identity.supabaseId) {
    return { error: jsonError("Photo upload needs a full account. Sign in again to continue.", 409) };
  }
  const limited = await enforceShared(req, "documents", identity.userId);
  if (limited) return { error: limited };
  return { identity: { ...identity, supabaseId: identity.supabaseId } };
}

/** The shared reader: a JSON object or a 400, and no prototype keys. */
async function readBody(req: Request) {
  try {
    return await readJsonObject(req);
  } catch (err) {
    if (err instanceof ValidationError) return null;
    throw err;
  }
}

async function _post(req: Request) {
  const who = await merchant(req);
  if (who.error) return who.error;
  const { identity } = who;
  const body = await readBody(req);
  if (!body) return jsonError("Send a JSON object.", 400);

  if (typeof body.productId !== "string") return jsonError("Choose a product.", 400);
  const product = await prisma.product.findFirst({
    where: { id: body.productId, vendor: { userId: identity.userId } },
    select: { id: true, vendorId: true },
  });
  if (!product) return jsonError("That product could not be found in your store.", 404);

  if (!isOwnProductImagePath(body.path, identity.supabaseId, product.id)) {
    return jsonError("That photo could not be matched to this product. Upload it again.", 409);
  }

  try {
    const storage = await productImageStorage(req);
    if (!(await storage.exists(body.path))) {
      return jsonError("That photo did not arrive. Try uploading it again.", 409);
    }
    const imageUrl = publicProductImageUrl(body.path);
    await prisma.product.updateMany({ where: { id: product.id, vendorId: product.vendorId }, data: { imageUrl } });
    return jsonOk({ imageUrl });
  } catch (err) {
    if (err instanceof ProductImageError) return jsonError(err.message, err.status);
    throw err;
  }
}

/**
 * Take the photo off a product. The object stays in storage: the merchant can
 * remove it there under their own policy, and a customer's open page that
 * still shows it should not break mid-view.
 */
async function _delete(req: Request) {
  const who = await merchant(req);
  if (who.error) return who.error;
  const body = await readBody(req);
  if (!body || typeof body.productId !== "string") return jsonError("Choose a product.", 400);
  const result = await prisma.product.updateMany({
    where: { id: body.productId, vendor: { userId: who.identity.userId } },
    data: { imageUrl: null },
  });
  return result.count ? jsonOk({ imageUrl: null }) : jsonError("That product could not be found in your store.", 404);
}

export const POST = observed("/api/vendors/products/image", _post);
export const DELETE = observed("/api/vendors/products/image", _delete);
