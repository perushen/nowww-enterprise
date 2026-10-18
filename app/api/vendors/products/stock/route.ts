import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
export const runtime = "nodejs";

/** Merchant-reported available units; no count is invented from availability. */
export async function PATCH(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  let body;
  try { body = await req.json(); } catch { return jsonError("Send stock details as a JSON object", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["productId", "stockRemaining", "variantLabel"].includes(key)) || typeof body.productId !== "string" || !body.productId || body.productId.length > 100 || !("stockRemaining" in body) || body.stockRemaining !== null && (!Number.isInteger(body.stockRemaining) || body.stockRemaining < 0 || body.stockRemaining > 1000000) || body.variantLabel !== undefined && body.variantLabel !== null && (typeof body.variantLabel !== "string" || body.variantLabel.trim().length > 80)) return jsonError("Use a nonnegative whole stock count or null for merchant-managed availability, and a variant label up to 80 characters", 400);
  try {
    const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
    if (!vendor) return jsonError("Complete merchant onboarding first", 404);
    const changed = await prisma.product.updateMany({ where: { id: body.productId, vendorId: vendor.id }, data: { stockRemaining: body.stockRemaining, ...(body.variantLabel !== undefined ? { variantLabel: typeof body.variantLabel === "string" ? body.variantLabel.trim() || null : null } : {}) } });
    return changed.count ? jsonOk({ updated: changed.count, availabilityMode: body.stockRemaining === null ? "merchant_managed" : "finite", stockRemaining: body.stockRemaining }) : jsonError("Product not found in your store", 404);
  } catch { return jsonError("Could not save stock. Refresh and check the product before retrying.", 409); }
}
