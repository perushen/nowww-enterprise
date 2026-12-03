import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/** Minimal receipt from immutable amounts, not today's catalogue or tariff. */
export async function GET(req: Request, { params }: Context) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Sign in to view your receipt.", 401);
  const { id } = await params;
  try {
    const booking = await prisma.booking.findFirst({
      where: { id, ...(actor.role === "ADMIN" ? {} : { userId: actor.userId }) },
      select: {
        id: true, type: true, status: true, currency: true, paymentStatus: true,
        totalCents: true, total: true, creditAppliedCents: true, paidAt: true, aiAgentLog: true,
        orderLines: { select: { nameSnapshot: true, variantSnapshot: true, quantity: true, unitCents: true, lineTotalCents: true }, orderBy: { createdAt: "asc" } },
        events: { where: { event: "COMPLETED" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        paystackAttempt: { select: { refundStatus: true } },
        partialAdjustments: { where: { status: { in: ["APPROVED", "PENDING", "CONFIRMED", "FAILED"] } }, orderBy: { createdAt: "asc" }, select: { id: true, quantity: true, amountCents: true, currency: true, status: true, orderLine: { select: { nameSnapshot: true } } } },
        substitutionOffers: { where: { state: "APPROVED" }, orderBy: { createdAt: "asc" }, select: { nameSnapshot: true, variantSnapshot: true, quantity: true, orderLine: { select: { nameSnapshot: true } } } },
        ledgerEntries:{where:{entryType:"CHARGE",account:"CUSTOMER"},select:{amountCents:true}},
      },
    });
    if (!booking) return jsonError("Receipt not found.", 404);
    const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
    const goodsCents = booking.orderLines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    const chargedCents=booking.ledgerEntries.length?booking.ledgerEntries.reduce((sum,entry)=>sum+entry.amountCents,0):["PAID","REFUNDED"].includes(booking.paymentStatus)?totalCents-booking.creditAppliedCents:0;
    const adjustments = booking.partialAdjustments ?? [];
    const goodsRefundedCents = adjustments.filter(item=>item.status==="CONFIRMED").reduce((sum,item)=>sum+item.amountCents,0);
    const log = booking.aiAgentLog && typeof booking.aiAgentLog === "object" && !Array.isArray(booking.aiAgentLog) ? booking.aiAgentLog as Record<string, unknown> : {};
    const refund = log.refund && typeof log.refund === "object" && !Array.isArray(log.refund) ? log.refund as Record<string, unknown> : {};
    const fare = log.fare && typeof log.fare === "object" && !Array.isArray(log.fare) ? log.fare as Record<string, unknown> : null;
    // Explicit allowlist prevents provider metadata or future private fields
    // being exposed just because a JSON snapshot was extended.
    const fareFields = ["version", "baseCents", "distanceCents", "minimumAdjustmentCents", "totalCents"];
    const projectedFare = fare ? Object.fromEntries(fareFields.filter(key => typeof fare[key] === "number" || key === "version" && typeof fare[key] === "string").map(key => [key, fare[key]])) : null;
    return jsonOk({ receipt: {
      bookingId: booking.id, service: booking.type, currency: booking.currency.toUpperCase(),
      status: booking.status, paymentStatus: booking.paymentStatus,
      totalCents, creditAppliedCents: booking.creditAppliedCents,
      chargedCents, goodsRefundedCents,
      goodsRefunds: adjustments.map(item=>({reference:item.id,item:item.orderLine.nameSnapshot,quantity:item.quantity,amountCents:item.amountCents,currency:item.currency.toUpperCase(),status:item.status})),
      substitutions: (booking.substitutionOffers ?? []).map(item=>({original:item.orderLine.nameSnapshot,replacement:item.nameSnapshot,variant:item.variantSnapshot,quantity:item.quantity})),
      transportCents: totalCents-goodsCents,
      paidAt: booking.paidAt, completedAt: booking.events[0]?.createdAt ?? null,
      items: booking.orderLines.map(line => ({ name: line.nameSnapshot, variant: line.variantSnapshot, quantity: line.quantity, unitPriceCents: line.unitCents, lineTotalCents: line.lineTotalCents })),
      fare: projectedFare,
      refund: { status: booking.paymentStatus === "REFUNDED" ? "CONFIRMED" : booking.paystackAttempt?.refundStatus ?? (typeof refund.status === "string" ? refund.status : "NONE"), amountCents: booking.paymentStatus === "REFUNDED" ? chargedCents : null },
    } });
  } catch {
    return jsonError("Your receipt is temporarily unavailable. Please retry.", 503);
  }
}
