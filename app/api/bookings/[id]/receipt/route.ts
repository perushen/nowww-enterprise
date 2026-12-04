import { CASH_REHEARSAL_PROVIDER } from "@/lib/cash-rehearsal";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError } from "@/lib/api";
import { canDownloadOrderReceipt } from "@/lib/order-receipt-status";
import { LIVE_CASH_PROVIDER } from "@/lib/cash-live/policy";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function receiptText(value: string) {
  return value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
}

const obj = (value: unknown): Record<string, unknown> =>
  value != null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

const safeCents = (cents: number): boolean => Number.isSafeInteger(cents) && cents >= 0;
const date = new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short",
});

export async function GET(req: Request, { params }: Params) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to download your order receipt.", 401);

  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return jsonError("Order not found.", 404);
  const order = await prisma.booking.findFirst({
    where: { id, userId: identity.userId },
    select: {
      id: true, status: true, type: true, paymentStatus: true, paymentProvider: true,
      currency: true, totalCents: true, paidAt: true, creditAppliedCents: true, aiAgentLog: true,
      vendor: { select: { businessName: true } },
      orderLines: {
        orderBy: [{createdAt:"asc"},{id:"asc"}],
        select: { nameSnapshot: true, quantity: true, unitCents: true, lineTotalCents: true },
      },
      events: { where: { event: "LIVE_CASH_COLLECTED" }, take: 2, select: {
        actorType: true, actorId: true, previousState: true, nextState: true, metadata: true,
      } },
      ledgerEntries: {
        where: { entryType: "CHARGE", account: "CUSTOMER" },
        select: { amountCents: true },
      },
    },
  });
  if (!order) return jsonError("Order not found.", 404);
  if (order.paymentProvider === CASH_REHEARSAL_PROVIDER) {
    return jsonError("This was a cash rehearsal. No real payment was collected, so there is no payment receipt.", 409);
  }
  if (!canDownloadOrderReceipt(order)) return jsonError("The receipt is available once the order is completed and paid.", 409);

  const total = order.totalCents;
  const currency = order.currency.toUpperCase();
  const credit = order.creditAppliedCents;
  const ride = order.type === "RIDE";
  const items = order.orderLines.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const charged = order.ledgerEntries.reduce((sum, entry) => sum + entry.amountCents, 0);
  const cash = order.paymentProvider === LIVE_CASH_PROVIDER;
  if (total == null || !order.paidAt || !/^[A-Z]{3}$/.test(currency) ||
      (ride ? order.orderLines.length !== 0 : order.orderLines.length === 0) ||
      ![total, items, credit, charged].every(safeCents) ||
      !order.orderLines.every(item => Number.isSafeInteger(item.quantity) && item.quantity > 0 &&
        safeCents(item.unitCents) && item.lineTotalCents === item.unitCents * item.quantity) ||
      items > total || credit > total || (!cash && charged + credit !== total)) {
    return jsonError("The receipt is not ready. Check your order history for updates.", 409);
  }

  if (cash) {
    const state = obj(obj(order.aiAgentLog).liveCash);
    const review = obj(state.review);
    const collected = order.events[0];
    const proof = obj(collected?.metadata);
    if (currency !== "ZAR" || credit !== 0 || order.ledgerEntries.length !== 0 ||
        !["WITH_GENERAL", "REMITTED"].includes(String(state.custody)) ||
        state.collectedAt !== order.paidAt.toISOString() ||
        review.bookingId !== order.id || typeof review.reviewId !== "string" || !/^[a-f0-9]{64}$/.test(review.reviewId) ||
        review.currency !== "zar" || review.goodsCents !== items || review.deliveryCents !== total - items ||
        review.totalCents !== total || order.events.length !== 1 || collected.actorType !== "DRIVER" || !collected.actorId ||
        collected.previousState !== "UNPAID" || collected.nextState !== "PAID" || proof.bookingId !== order.id ||
        proof.reviewId !== review.reviewId || proof.amountCents !== total || proof.custody !== "WITH_GENERAL" ||
        proof.payoutExcluded !== true) {
      return jsonError("The cash receipt is not ready. Check your order history for updates.", 409);
    }
  }

  const money = (cents: number) => `${currency} ${(cents / 100).toFixed(2)}`;
  const log = order.aiAgentLog;
  const test = order.paymentProvider === "demo" ||
    (log != null && typeof log === "object" && !Array.isArray(log) && log.testMode === true);
  const lines = [
    ride ? "NOWWW | Ride receipt" : "NOWWW | Order receipt",
    ...(test ? ["Test order. No real payment verified."] : []),
    `${ride ? "Ride" : "Order"} reference: ${order.id}`,
    ...(order.vendor ? [`Store: ${receiptText(order.vendor.businessName)}`] : []),
    `Payment recorded: ${date.format(order.paidAt)} SAST`,
    "",
    ...order.orderLines.map(i => `${i.quantity} × ${receiptText(i.nameSnapshot)} @ ${money(i.unitCents)}: ${money(i.lineTotalCents)}`),
    "",
    ...(ride ? [`Ride fare: ${money(total)}`] : [
      `Items: ${money(items)}`,
      ...(total > items ? [`Delivery: ${money(total - items)}`] : []),
      `Order total: ${money(total)}`,
    ]),
    ...(credit > 0 ? [`Rewards applied: ${money(credit)}`] : []),
    cash ? `Cash received: ${money(total)}` : `Amount charged: ${money(charged)}`,
    "",
    "This is a payment receipt, not a VAT invoice.",
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="nowww-order-receipt-${id}.txt"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
