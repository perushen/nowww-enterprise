import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { proposePartialAdjustment, decidePartialAdjustment } from "@/lib/partial-fulfilment";
import { partialFulfilmentEnabled } from "@/lib/partial-policy";
import { MerchantActionError } from "@/lib/merchant-action-error";
import { enforce } from "@/lib/rate-limit";
export const runtime = "nodejs";
type Params = { params: Promise<{ id: string }> };
export async function GET(req: Request, { params }: Params) {
  const actor = await resolveIdentity(req); if (!actor) return jsonError("Unauthorized", 401);
  const { id } = await params;
  const booking = await prisma.booking.findUnique({ where: { id }, select: { userId: true, vendor: { select: { userId: true } }, orderLines: { select: { id: true, nameSnapshot: true, variantSnapshot: true, quantity: true, unitCents: true } }, partialAdjustments: { orderBy: { createdAt: "desc" }, select: { id: true, orderLineId: true, quantity: true, unitCents: true, amountCents: true, currency: true, reason: true, status: true, expiresAt: true, approvedAt: true } } } });
  if (!booking || booking.userId !== actor.userId && booking.vendor?.userId !== actor.userId) return jsonError("Order not found", 404);
  return jsonOk({ enabled: partialFulfilmentEnabled(), lines: booking.orderLines, adjustments: booking.partialAdjustments, customer: booking.userId === actor.userId });
}
export async function POST(req: Request, { params }: Params) {
  const actor = await resolveIdentity(req); if (!actor) return jsonError("Unauthorized", 401);
  const { id } = await params;
  let body; try { body = await req.json(); } catch { return jsonError("Send an omitted-goods action", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || !["propose", "approve", "decline"].includes(body.action)) return jsonError("Choose an omitted-goods action", 400);
  const fields = body.action === "propose" ? ["action", "orderLineId", "quantity", "reason"] : ["action", "adjustmentId", "confirmed"];
  if (Object.keys(body).some(key => !fields.includes(key))) return jsonError("Only the reviewed omitted quantity and identifiers can be submitted", 400);
  if (body.action === "propose") {
    if (actor.role !== "VENDOR") return jsonError("Merchants only", 403);
    if (typeof body.orderLineId !== "string" || !body.orderLineId || body.orderLineId.length > 200 || !Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 20 || typeof body.reason !== "string" || body.reason.trim().length < 10 || body.reason.trim().length > 1000) return jsonError("Choose an ordered line, whole omitted quantity and reason (10–1000 characters)", 400);
  } else if (typeof body.adjustmentId !== "string" || !body.adjustmentId || body.adjustmentId.length > 200 || body.action === "approve" && body.confirmed !== true) return jsonError("Explicitly approve the omitted quantity and goods-only refund before continuing", 400);
  const limited = enforce(req, "claim", actor.userId, "Too many order review actions. Wait and retry."); if (limited) return limited;
  try { return jsonOk(body.action === "propose" ? { adjustment: await proposePartialAdjustment(actor.userId, id, body.orderLineId, body.quantity, body.reason.trim()) } : { adjustment: await decidePartialAdjustment(actor.userId, id, body.adjustmentId, body.action === "approve") }); }
  catch (error) { return jsonError(error instanceof MerchantActionError ? error.message : "Could not record this review. Refresh the order and ask an operator to check the refund.", error instanceof MerchantActionError ? error.status : 409); }
}
