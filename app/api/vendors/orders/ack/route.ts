import { operationalPaymentGuard } from "@/lib/payment-provenance-server";
import { knownTestPayment } from "@/lib/test-payment";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { notifyCustomer, notifyOnlineDrivers } from "@/lib/notifications";
import { canMerchantTransition } from "@/lib/booking-lifecycle";
import { recordBookingEvent } from "@/lib/booking-events";
import { logError } from "@/lib/observability";

export const runtime = "nodejs";

type MerchantStage = {
  merchantStatus: string;
  status: string;
  paymentStatus: string;
  fulfillment: string;
  driverId: string | null;
  dispatchReady: boolean;
};

/** A retry confirms the current, still-open paid state, not historical success. */
function acknowledged(order: MerchantStage, ready: boolean) {
  if (order.paymentStatus !== "PAID" || order.merchantStatus !== (ready ? "READY" : "PREPARING")) return false;
  if (order.fulfillment === "collection") {
    return !order.driverId && !order.dispatchReady && order.status === (ready ? "ARRIVED" : "IN_PROGRESS");
  }
  if (order.fulfillment !== "delivery") return false;
  if (!ready) return order.status === "PENDING" && !order.driverId && !order.dispatchReady;
  // The driver may have claimed an already-ready order since the response
  // was lost. Never treat a terminal or refunded order as acknowledged.
  return order.dispatchReady && (order.status === "PENDING" ? !order.driverId
    : ["ASSIGNED", "IN_PROGRESS", "ARRIVED"].includes(order.status) && Boolean(order.driverId));
}

export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);

  let body;
  try { body = await req.json(); } catch { return jsonError("Invalid order action", 400); }
  // Omitted action remains compatible with installed clients; an explicitly
  // malformed action must never silently become 'prepare'.
  if (typeof body?.bookingId !== "string" || !body.bookingId.trim()
      || (body.action !== undefined && !["prepare", "ready"].includes(body.action))) {
    return jsonError("Invalid order action", 400);
  }

  try {
    const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId } });
    const booking = await prisma.booking.findUnique({ where: { id: body.bookingId } });
    if (!vendor || !booking || booking.vendorId !== vendor.id) return jsonError("Order not found", 404);
    if (vendor.approvalStatus !== "APPROVED") return jsonError("This merchant account is not approved to fulfil orders", 403);
    if (vendor.proposalOnly) return jsonError("This is a pilot store. It fulfils orders once it is switched live.", 403);

    const ready = body.action === "ready";
    const from = ready ? "PREPARING" : "PENDING";
    const to = ready ? "READY" : "PREPARING";
    const collection = booking.fulfillment === "collection";
    const expectedStatus = collection && ready ? "IN_PROGRESS" : "PENDING";

    const paymentGuard=await operationalPaymentGuard(booking);
    if(!paymentGuard)return jsonError("Payment evidence needs reconciliation. Do not prepare this order.",409);
    if (acknowledged(booking, ready)) return jsonOk({ ok: true });
    if (knownTestPayment(booking)||booking.paymentStatus !== "PAID" || (booking.fulfillment !== "delivery" && !collection)
        || booking.status !== expectedStatus || booking.driverId || !canMerchantTransition(booking.merchantStatus, to)) {
      return jsonError("Payment or order status changed. Refresh and try again.", 409);
    }

    const now = new Date();
    const changed = await prisma.booking.updateMany({
      where: {
        ...paymentGuard,id: booking.id, vendorId: vendor.id, paymentStatus: "PAID",
        merchantStatus: from, status: expectedStatus, fulfillment: booking.fulfillment, driverId: null,
        vendor: { is: { userId: actor.userId, approvalStatus: "APPROVED", proposalOnly: false } },
      },
      data: {
        merchantStatus: to, dispatchReady: ready && !collection, lifecycleUpdatedAt: now,
        ...(ready && !collection ? { dispatchOpenedAt: now } : {}),
        ...(collection ? { status: ready ? "ARRIVED" : "IN_PROGRESS" } : {}),
      },
    });
    if (!changed.count) {
      // Recover a concurrent identical action from authoritative reads. No
      // duplicate event or notice, and no success on a changed owner/mode.
      const [currentVendor, current] = await Promise.all([
        prisma.vendor.findUnique({ where: { userId: actor.userId } }),
        prisma.booking.findUnique({ where: { id: booking.id } }),
      ]);
      if (currentVendor?.id === vendor.id && currentVendor.approvalStatus === "APPROVED"
          && !currentVendor.proposalOnly && current?.vendorId === vendor.id
          && current.fulfillment === booking.fulfillment && acknowledged(current, ready)&&await operationalPaymentGuard(current)) {
        return jsonOk({ ok: true });
      }
      return jsonError("Payment or order status changed. Refresh and try again.", 409);
    }

    await recordBookingEvent({ bookingId: booking.id, event: ready ? "MERCHANT_READY" : "MERCHANT_PREPARING", actorType: "MERCHANT", actorId: vendor.id, previousState: booking.merchantStatus, nextState: to, metadata: { fulfillment: booking.fulfillment } });
    if (ready && !collection) await recordBookingEvent({ bookingId: booking.id, event: "DISPATCH_OPENED", actorType: "SYSTEM", previousState: "HELD", nextState: "DISPATCHABLE" });
    // The state change is already committed. A notice failure must not invite a
    // duplicate action; reconciliation and the order itself are authoritative.
    try {
      await notifyCustomer({ userId: booking.userId, bookingId: booking.id, href: `/track/${booking.id}`, title: ready ? (collection ? "Ready for collection" : "Order ready for pickup") : "Store preparing your order", body: ready ? (collection ? "Your order is ready to collect." : "Your merchant is ready. A nearby Admiral can now accept the delivery.") : `${vendor.businessName} is preparing your items.`, type: ready ? "MERCHANT_READY" : "MERCHANT_ACCEPTED" });
      if (ready && !collection) await notifyOnlineDrivers({ bookingId: booking.id, type: booking.type, total: booking.total });
    } catch (error) {
      logError("[merchantAckNotice]", error, booking.id);
    }
    return jsonOk({ ok: true });
  } catch (error) {
    logError("[merchantAck]", error);
    return jsonError("Could not verify the order update. Refresh before trying again.", 503);
  }
}
