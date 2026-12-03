import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { decideSubstitution, proposeSubstitution } from "@/lib/substitutions";
import { MerchantActionError } from "@/lib/merchant-fulfilment";
import { enforce } from "@/lib/rate-limit";
export const runtime = "nodejs";
type Params = { params: Promise<{ id: string }> };
export async function GET(req: Request, { params }: Params) {
  const actor = await resolveIdentity(req); if (!actor) return jsonError("Unauthorized", 401);
  const { id } = await params;
  const booking = await prisma.booking.findUnique({ where: { id }, select: { userId: true, vendor: { select: { userId: true } }, orderLines: { select: { id: true, productId: true, nameSnapshot: true, variantSnapshot: true, quantity: true, unitCents: true } }, substitutionOffers: { orderBy: { createdAt: "desc" }, select: { id: true, orderLineId: true, nameSnapshot: true, variantSnapshot: true, unitCents: true, quantity: true, currency: true, reason: true, state: true, expiresAt: true, decidedAt: true } } } });
  if (!booking || booking.userId !== actor.userId && booking.vendor?.userId !== actor.userId) return jsonError("Order not found", 404);
  return jsonOk({ lines: booking.orderLines, offers: booking.substitutionOffers, customer: booking.userId === actor.userId });
}
export async function POST(req: Request, { params }: Params) {
  const actor = await resolveIdentity(req); if (!actor) return jsonError("Unauthorized", 401);
  const { id } = await params;
  let body; try { body = await req.json(); } catch { return jsonError("Send a replacement action", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || !["propose", "approve", "decline"].includes(body.action)) return jsonError("Choose a replacement action", 400);
  const fields = body.action === "propose" ? ["action", "orderLineId", "replacementProductId", "reason"] : ["action", "offerId", "confirmed"];
  if (Object.keys(body).some(key => !fields.includes(key))) return jsonError("Only the replacement action and reviewed identifiers can be submitted", 400);
  if (body.action === "propose") {
    if (actor.role !== "VENDOR") return jsonError("Merchants only", 403);
    if (typeof body.orderLineId !== "string" || body.orderLineId.length > 200 || typeof body.replacementProductId !== "string" || body.replacementProductId.length > 100 || typeof body.reason !== "string" || body.reason.trim().length < 10 || body.reason.trim().length > 1000) return jsonError("Choose an ordered line, replacement SKU and reason (10–1000 characters)", 400);
  } else if (typeof body.offerId !== "string" || !body.offerId || body.offerId.length > 200 || body.action === "approve" && body.confirmed !== true) return jsonError("Explicitly confirm the exact replacement before approving it", 400);
  const limited = enforce(req, "claim", actor.userId, "Too many replacement actions. Wait and retry."); if (limited) return limited;
  try { return jsonOk(body.action === "propose" ? { offer: await proposeSubstitution(actor.userId, id, body.orderLineId, body.replacementProductId, body.reason.trim()) } : await decideSubstitution(actor.userId, id, body.offerId, body.action === "approve")); }
  catch (error) { return jsonError(error instanceof MerchantActionError ? error.message : "The replacement could not be recorded. Refresh and check the order before retrying.", error instanceof MerchantActionError ? error.status : 409); }
}
