/**
 * How the merchant portal talks about an order.
 *
 * Gate A in docs/PILOT.md is a paid order the merchant accepts. The portal
 * listed every order the same way -- "GROCERY · PENDING", "PAID · cmud…" --
 * in a list below the product editor, so the one order that needed the
 * merchant now looked like the ones that did not, and a merchant with the
 * tab in the background had no sign of it at all. An order left waiting is
 * flagged to the operator after NOWWW_MERCHANT_RESPONSE_SECONDS; the customer
 * has already paid.
 *
 * No imports, so the app carries it too: mobile/src/merchant-orders.ts is a
 * byte-for-byte copy (the app cannot import from outside mobile/), and
 * tests/merchant-orders.mts fails if the two differ. Change this, then copy it.
 */

export type MerchantOrder = {
  id: string;
  status: string;
  paymentStatus?: string;
  merchantStatus?: string;
  fulfillment?: string;
  createdAt?: string;
};

/** Paid, not yet accepted, and not closed: the orders that need the merchant now. */
export function waitingForMerchant(order: MerchantOrder) {
  return order.paymentStatus === "PAID"
    && (order.merchantStatus ?? "PENDING") === "PENDING"
    && !["CANCELLED", "COMPLETED"].includes(order.status);
}

/** One plain phrase for where an order stands, from the merchant's side. */
export function merchantOrderLabel(order: MerchantOrder) {
  if (order.merchantStatus === "REJECTED") return order.paymentStatus === "REFUNDED" ? "Rejected — refund verified" : "Rejected — refund follow-up needed";
  if (order.status === "CANCELLED") return "Cancelled";
  if (order.status === "COMPLETED") return "Completed";
  if (order.paymentStatus === "REFUNDED") return "Refunded";
  if (order.paymentStatus !== "PAID") return "Not paid yet — do not prepare";
  switch (order.merchantStatus) {
    case "PREPARING": return "Preparing";
    case "READY": return order.fulfillment === "delivery" ? "Ready — waiting for the General" : "Ready for collection";
    default: return "Paid — waiting for you to accept";
  }
}

/** The browser tab, so a waiting order shows even when the portal is not in front. */
export function merchantTabTitle(waiting: number) {
  return waiting > 0
    ? `(${waiting}) ${waiting === 1 ? "Order" : "Orders"} waiting · NOWWW Merchant`
    : "NOWWW Merchant";
}

/** "3 min ago", from when the order was placed. */
export function placedAgo(createdAt: string | undefined, now = Date.now()) {
  if (!createdAt) return "";
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min ago`;
}
