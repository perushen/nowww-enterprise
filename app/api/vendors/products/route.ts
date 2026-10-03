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
      const current = await prisma.product.findFirst({ where: { id: body.id, vendorId: vendor.id }, select: { priceConfirmed: true } });
      if (!current) return jsonError("Product not found in your store", 404);
      // The owner saving a price is the owner confirming it. A pilot proposal's
      // prices were indicative (lib/proposal-go-live.ts), and an unconfirmed
      // price is never offered to a paying customer: showing one needs its
      // price saved first.
      const confirming = data.price !== undefined;
      if (data.available === true && !current.priceConfirmed && !confirming && !vendor.proposalOnly) {
        return jsonError("This product's price was never confirmed. Open Edit, check the price and save it to show the product.", 409);
      }
      const result = await prisma.product.updateMany({ where: { id: body.id, vendorId: vendor.id }, data: { ...data, ...(confirming ? { priceConfirmed: true } : {}) } });
      return result.count ? jsonOk({ updated: result.count }) : jsonError("Product not found in your store", 404);
    }
    const product = await prisma.product.create({ data: { vendorId: vendor.id, name: data.name!, price: data.price!, category: data.category!, available: data.available!, description: data.description ?? null, aisle: data.aisle ?? null } });
    return Response.json({ product }, { status: 201 });
  } catch { return jsonError("Could not save product. Please try again.", 500); }
}
export const POST = (req: Request) => save(req, false);
export const PATCH = (req: Request) => save(req, true);
