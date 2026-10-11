import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
export const runtime = "nodejs";
export async function PATCH(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Sign in to update stock.", 401);
  if (actor.role !== "VENDOR") return jsonError("Merchant access required.", 403);
  try {
    const body = await readJsonObject(req); only(body, ["productId", "expectedRemaining", "remaining"]);
    if (typeof body.productId !== "string" || !body.productId || body.productId.length > 100) throw new ValidationError("Choose a product.");
    for (const key of ["expectedRemaining", "remaining"]) if (body[key] !== null && (!Number.isSafeInteger(body[key]) || (body[key] as number) < 0 || (body[key] as number) > 1000000)) throw new ValidationError("Use an unreserved stock count from 0 to 1,000,000, or null for untracked stock.");
    const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
    if (!vendor) return jsonError("Complete merchant onboarding first.", 404);
    const productId = body.productId;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Product" WHERE "id" = ${productId} AND "vendorId" = ${vendor.id} FOR UPDATE`);
      const product = await tx.product.findFirst({ where: { id: productId, vendorId: vendor.id } });
      if (!product) throw new ValidationError("Product not found in your store.");
      if (product.stockRemaining !== body.expectedRemaining) throw new ValidationError("Stock changed. Reload the current unreserved count before updating it.");
      if (body.remaining === null && await tx.inventoryHold.findFirst({ where: { status: "ACTIVE", items: { array_contains: [{ productId }] } } })) throw new ValidationError("This product has active reservations. Keep counted stock until they resolve.");
      await tx.product.update({ where: { id: productId }, data: { stockRemaining: body.remaining as number | null } });
      await tx.productAudit.create({ data: { productId, actorId: actor.userId, kind: "UNRESERVED_STOCK", previous: { remaining: product.stockRemaining }, next: { remaining: body.remaining } as Prisma.InputJsonValue } });
    });
    return jsonOk({ remaining: body.remaining, mode: body.remaining === null ? "untracked" : "counted" });
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(error.message, 400);
    return jsonError("Stock could not be updated. Reload before trying again.", 503);
  }
}
