import { CASH_FRESHSTOP_VENDOR } from "@/lib/cash-rehearsal";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { validateProduct } from "@/lib/merchant-validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);
  return jsonOk({ products: await prisma.product.findMany({ where: { vendorId: vendor.id }, orderBy: { name: "asc" } }), vendorId: vendor.id });
}
async function save(req: Request, partial: boolean) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  let body;
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
  const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
  if (!vendor) return jsonError("Complete merchant onboarding first", 404);
  let data;
  try {
    data = validateProduct(body, vendor.services, partial);
    if (partial && (typeof body.id !== "string" || !body.id || body.id.length > 100)) throw Error("Product ID required");
  } catch (e) { return jsonError(getErrorMessage(e, "That product could not be saved. Check the details and try again."), 400); }
  try {
    if (partial) {
      const current = await prisma.product.findFirst({ where: { id: body.id, vendorId: vendor.id }, select: { name: true, price: true, category: true, priceConfirmed: true, available: true } });
      if (!current) return jsonError("Product not found in your store", 404);
      // Saving edits is not confirmation. If a shelf fact changed, hide the
      // item until the owner checks that exact item and price again.
      const changedShelf = (data.price !== undefined && data.price !== current.price)
        || (data.name !== undefined && data.name !== current.name)
        || (data.category !== undefined && data.category.toLowerCase() !== current.category.toLowerCase());
      if (vendor.id === CASH_FRESHSTOP_VENDOR && data.available === true && !current.available && !changedShelf) {
        return jsonError("Record the current quantity in Confirm shelf prices and stock before making this item available.", 409);
      }
      if (data.available === true && !current.priceConfirmed && !changedShelf) {
        return jsonError("This product is awaiting shelf review. Check its price and stock under Confirm shelf prices and stock.", 409);
      }
      const result = await prisma.product.updateMany({
        where: { id: body.id, vendorId: vendor.id, ...current },
        data: { ...data, ...(changedShelf ? {priceConfirmed:false,available:false} : {}) },
      });
      if(!result.count)return jsonError("This product changed while you were editing. Refresh and review the latest version.",409);
      return jsonOk({ updated: result.count, requiresShelfReview: changedShelf || !current.priceConfirmed });
    }
    const product = await prisma.product.create({ data: { vendorId: vendor.id, name: data.name!, price: data.price!, category: data.category!, available: false, priceConfirmed: false, description: data.description ?? null, aisle: data.aisle ?? null } });
    return Response.json({ product }, { status: 201 });
  } catch { return jsonError("Could not save product. Please try again.", 500); }
}
export const POST = (req: Request) => save(req, false);
export const PATCH = (req: Request) => save(req, true);
