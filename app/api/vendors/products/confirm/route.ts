import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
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
export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);

  let body: { ids?: unknown };
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
  const ids = Array.isArray(body?.ids) ? body.ids : null;
  if (!ids || !ids.length || ids.length > 1000 || !ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 100)) {
    return jsonError("Choose the products whose prices you have checked.", 400);
  }

  const result = await prisma.product.updateMany({
    where: { vendorId: vendor.id, id: { in: ids as string[] }, priceConfirmed: false },
    data: { priceConfirmed: true, available: true },
  });
  return jsonOk({ confirmed: result.count });
}
