import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { adminEmails } from "@/lib/auth/admin";
import { privilegedMfa } from "@/lib/auth/privileged-mfa";
import { jsonError, jsonOk } from "@/lib/api";
import { publicEvidence, ALLERGENS } from "@/lib/product-evidence";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Sign in as an authorised operator.", 401);
  if (actor.role !== "ADMIN" || (actor.mode !== "demo" && !adminEmails().includes(actor.email.toLowerCase()))) return jsonError("Operator access required.", 403);
  if (!(await privilegedMfa(req, actor))) return jsonError("Complete multifactor sign-in before reviewing product evidence.", 403);
  try {
    const body = await readJsonObject(req); only(body, ["productId", "evidence"]);
    if (typeof body.productId !== "string" || !body.productId || body.productId.length > 100) throw new ValidationError("Choose a product.");
    let evidence = null;
    if (body.evidence !== null) {
      const input = body.evidence;
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new ValidationError("Supply reviewed evidence or explicitly revoke it.");
      const e = input as Record<string, unknown>; only(e, ["reference", "claims", "freeFrom", "expiresAt"]);
      if (typeof e.reference !== "string" || e.reference.trim().length < 3 || e.reference.length > 200 || typeof e.expiresAt !== "string" || !Array.isArray(e.claims) || e.claims.length > 3 || !Array.isArray(e.freeFrom) || e.freeFrom.length > ALLERGENS.length || !e.claims.length && !e.freeFrom.length || e.claims.some(c => !["halal", "vegan", "vegetarian"].includes(String(c))) || e.freeFrom.some(a => !(ALLERGENS as readonly unknown[]).includes(a))) throw new ValidationError("Record a product-specific source, supported claims and expiry.");
      const expiry = Date.parse(e.expiresAt);
      if (!Number.isFinite(expiry) || expiry <= Date.now() || expiry > Date.now() + 366 * 86400000) throw new ValidationError("Evidence must expire within the next year.");
      evidence = { schemaVersion: 1, reference: e.reference.trim(), claims: [...new Set(e.claims)], freeFrom: [...new Set(e.freeFrom)], expiresAt: new Date(expiry).toISOString(), verifiedAt: new Date().toISOString(), reviewedBy: actor.userId };
    }
    await prisma.$transaction(async tx => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Product" WHERE "id" = ${body.productId} FOR UPDATE`);
      const product = await tx.product.findUnique({ where: { id: body.productId as string } });
      if (!product) throw new ValidationError("Product not found.");
      await tx.product.update({ where: { id: product.id }, data: { dietaryEvidence: evidence ?? Prisma.DbNull } });
      await tx.productAudit.create({ data: { productId: product.id, actorId: actor.userId, kind: "DIETARY_EVIDENCE", previous: product.dietaryEvidence ?? Prisma.JsonNull, next: evidence ?? Prisma.JsonNull } });
    });
    return jsonOk({ evidence: publicEvidence(evidence) ?? null });
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(error.message, 400);
    return jsonError("Product evidence could not be saved. Nothing was changed.", 503);
  }
}
