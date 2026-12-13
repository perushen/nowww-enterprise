/**
 * Where a customer's order stands, in one sentence.
 *
 * The directive (§10) asks for precise states -- "Payment is waiting", "The
 * merchant is preparing your order", "A General has accepted your ride" --
 * and never "Done" for something that is not. And (§8, §15) a returning
 * customer should see their active order first rather than hunting for it:
 * the home page showed nothing about an order in progress.
 *
 * Every sentence is derived from the booking's own fields. Nothing here
 * promises a time.
 */

export type CustomerOrder = {
  id: string;
  type: string;
  status: string;
  paymentStatus?: string;
  merchantStatus?: string | null;
  fulfillment?: string | null;
};

export function isOpenOrder(order: CustomerOrder) {
  return !["COMPLETED", "CANCELLED"].includes(order.status);
}

export function customerOrderLine(order: CustomerOrder): string {
  const ride = order.type === "RIDE";
  if (order.status === "CANCELLED") return "This order was cancelled.";
  if (order.status === "COMPLETED") return ride ? "Your ride is complete." : "Your order is complete.";
  if (order.paymentStatus !== "PAID") return "Payment is waiting.";
  // A collection order has no General. The store's acknowledgement moves it to
  // IN_PROGRESS while preparing and ARRIVED once it is ready, so those states
  // describe the store, not someone on the road.
  if (order.fulfillment === "collection") {
    switch (order.status) {
      case "IN_PROGRESS": return "The store is preparing your order.";
      case "ARRIVED": return "Your order is ready to collect.";
    }
  }
  switch (order.status) {
    case "ASSIGNED": return ride ? "An Admiral has accepted your ride." : "An Admiral is on the way to collect your order.";
    case "IN_PROGRESS": return ride ? "You are on your way." : "Your order is on its way.";
    case "ARRIVED": return "Your Admiral is outside.";
  }
  if (ride) return "Looking for an Admiral near you.";
  switch (order.merchantStatus) {
    case "PREPARING": return "The store is preparing your order.";
    case "READY": return order.fulfillment === "delivery" ? "Your order is ready. Finding an Admiral to bring it." : "Your order is ready to collect.";
    default: return "Paid. Waiting for the store to accept.";
  }
}
