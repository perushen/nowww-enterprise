import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { validMerchantPrice } from "@/lib/merchant-validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The owner confirms the prices they have checked, several at once.
 *
 * A pilot proposal's prices are indicative (priceConfirmed: false), and going
 * live hides every one the owner has not confirmed (lib/proposal-go-live.ts).
 * One at a time that was Edit, Save and Show for each of forty products. Here
 * the owner sees each name and price and confirms the ones that are right;
 * confirming a price is the owner saying it, so the product is shown again.
 *
 * Only this owner's own products, and only ones still unconfirmed: a price
 * already confirmed, or another store's product, is left exactly as it is.
 */
type CheckedItem = { id: string; price: number };
function validId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= 100;
}
function validItem(item: unknown): item is CheckedItem {
  return typeof item === "object" && item !== null && "id" in item && validId(item.id)
    && "price" in item && validMerchantPrice(item.price);
}

export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);

  let body: { items?: unknown; ids?: unknown };
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
  // An ID alone is not a price confirmation. Old installed clients must
  // refresh/update rather than unknowingly confirm a changed shelf price.
  const items = body?.items;
  if (body?.ids !== undefined || !Array.isArray(items) || !items.length || items.length > 1000
      || !items.every(validItem) || new Set(items.map(({ id }) => id)).size !== items.length) {
    return jsonError("Review the current shelf prices and select each product once. Update your app if needed.", 400);
  }
  const checked = { OR: items.map(({ id, price }) => ({ id, price })) };

  const result = await prisma.product.updateMany({
    where: { vendorId: vendor.id, priceConfirmed: false, ...checked },
    data: { priceConfirmed: true, available: true },
  });
  return jsonOk({ confirmed: result.count });
}
