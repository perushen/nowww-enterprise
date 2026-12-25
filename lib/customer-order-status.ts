import { isTestPaymentStatus, knownTestPayment, TEST_PAYMENT_MESSAGE,TEST_REFUND_MESSAGE } from "./test-payment";
export { isTestPaymentStatus } from "./test-payment";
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

export type PaymentReviewState="CLEAR"|"HELD"|"REFUND_REVIEW";
export const REVIEW_PAYMENT_MESSAGE="Payment is under review. Do not pay again. Contact support with your order reference.";
export const REVIEW_REFUND_MESSAGE="Payment and refund evidence are under review. A refund is not yet confirmed. Do not pay again. Contact support with your order reference.";
export type CustomerOrder = {
  id: string;
  type: string;
  status: string;
  paymentStatus?: string;
  paymentReview?: PaymentReviewState;
  merchantStatus?: string | null;
  fulfillment?: string | null;
  canConfirmCollection?: boolean;
};


/** The same authoritative collection fields used by the mutation and read routes. */
export type CollectionRecord = {
  userId: string; vendorId: string | null; fulfillment: string;
  merchantStatus: string; status: string; paymentStatus: string;
  driverId: string | null; dispatchReady: boolean; aiAgentLog: unknown;
};

export function ownsCollection(booking: CollectionRecord, userId: string) {
  const commerce = booking.aiAgentLog as {source?: string; vendorId?: string; fulfillment?: string} | null;
  return Boolean(userId) && booking.userId === userId && Boolean(booking.vendorId)
    && booking.fulfillment === "collection" && commerce?.source === "noah-commerce"
    && commerce.fulfillment === "collection" && commerce.vendorId === booking.vendorId;
}
export function collectionPaidReady(booking: CollectionRecord) {
  return !knownTestPayment(booking)&&booking.paymentStatus === "PAID" && booking.merchantStatus === "READY"
    && booking.driverId === null && booking.dispatchReady === false;
}
export function collectionReadyForOwner(booking: CollectionRecord, userId: string) {
  return ownsCollection(booking, userId) && collectionPaidReady(booking) && booking.status === "ARRIVED";
}

/** A missing permission flag (old server, driver/admin view or partial read) is not approval. */
export function paymentReviewClear(order:unknown){return object(order)&&order.paymentReview==="CLEAR"&&!isTestPaymentStatus(order.paymentStatus);}
export function paymentReviewHeld(order:unknown){return object(order)&& (order.paymentReview==="HELD"||order.paymentReview==="REFUND_REVIEW");}
export function canReviewCustomerPayment(order:unknown){return object(order)&&paymentReviewClear(order)&&["PENDING","ASSIGNED","IN_PROGRESS","ARRIVED"].includes(String(order.status))&&["UNPAID","PENDING","FAILED"].includes(String(order.paymentStatus));}
export function canConfirmCollection(order: CustomerOrder | null | undefined) {
  return Boolean(order && paymentReviewClear(order) && order.canConfirmCollection === true && order.fulfillment === "collection"
    && order.status === "ARRIVED" && order.paymentStatus === "PAID" && order.merchantStatus === "READY");
}

type OrderResponseMeta = Pick<Response, "status" | "redirected" | "url" | "headers">;
export function isDirectOrderJson(response: OrderResponseMeta, expectedUrl: string) {
  return response.status === 200 && response.redirected === false && response.url === expectedUrl
    && response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}

const bookingStates = new Set(["PENDING","ASSIGNED","IN_PROGRESS","ARRIVED","COMPLETED","CANCELLED"]);
const paymentStates = new Set(["UNPAID","PENDING","PAID","FAILED","REFUNDED","TEST_PAID","TEST_REFUNDED"]);
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
function ownOrderRow(row: unknown, owner: string): row is Record<string,unknown> {
  return object(row) && nonempty(row.id) && row.userId === owner && nonempty(row.type)
    && typeof row.status === "string" && bookingStates.has(row.status)
    && typeof row.paymentStatus === "string" && paymentStates.has(row.paymentStatus)
    && (row.paymentReview===undefined||(typeof row.paymentReview==="string"&&["CLEAR","HELD","REFUND_REVIEW"].includes(row.paymentReview)))
    && typeof row.total === "number" && Number.isFinite(row.total) && row.total >= 0
    && typeof row.createdAt === "string" && Number.isFinite(Date.parse(row.createdAt));
}
export function matchesCustomerOrders(data: unknown, expectedOwner?: string) {
  if (!object(data) || !Array.isArray(data.bookings)) return false;
  if (data.scope === "anonymous") return data.bookings.length === 0 && data.ownerId === undefined;
  if (data.scope !== "self" || !nonempty(data.ownerId) || (expectedOwner && data.ownerId !== expectedOwner)) return false;
  const owner = data.ownerId;
  const ids = new Set<unknown>();
  for (const row of data.bookings) {
    if (!ownOrderRow(row,owner) || ids.has(row.id)) return false;
    ids.add(row.id);
  }
  return true;
}
export function matchesCustomerBooking(data: unknown, bookingId: string, expectedOwner?: string) {
  return object(data) && data.scope === "self" && nonempty(data.ownerId)
    && (!expectedOwner || data.ownerId === expectedOwner)
    && ownOrderRow(data.booking,data.ownerId) && data.booking.id === bookingId;
}

/** Only an exact direct response can confirm this action, never a login redirect or stale order. */
export function matchesCollectionReceipt(response: OrderResponseMeta,
  data: unknown, bookingId: string, expectedUrl: string) {
  const receipt = data as {ok?: unknown; bookingId?: unknown; status?: unknown} | null;
  return isDirectOrderJson(response,expectedUrl) && !!bookingId && receipt?.ok === true && receipt.bookingId === bookingId && receipt.status === "COMPLETED";
}

/** Exact customer self receipts. Native callers additionally bind authSubject to the session. */
function matchesSelfReceipt(data:unknown, expectedOwner?:string) {
 return object(data) && data.scope==="self" && nonempty(data.ownerId) && (!expectedOwner||data.ownerId===expectedOwner);
}
export function matchesCancellationReceipt(response:OrderResponseMeta, data:unknown, bookingId:string, expectedUrl:string, expectedOwner?:string) {
 if(!isDirectOrderJson(response,expectedUrl)||!matchesSelfReceipt(data,expectedOwner)||!object(data)||!object(data.booking))return false;
 const row=data.booking;
 return row.id===bookingId && nonempty(bookingId) && row.userId===data.ownerId && row.status==="CANCELLED"
   && typeof row.paymentStatus==="string" && paymentStates.has(row.paymentStatus)
   && row.otpCode===null && row.pickupCode===null && row.canConfirmCollection===false
   && row.stripeSessionId===undefined && row.stripePaymentIntentId===undefined
   && row.ozowReference===undefined && row.ozowTransactionId===undefined;
}
export function matchesHandoverReceipt(response:OrderResponseMeta, data:unknown, bookingId:string, stage:"pickup"|"delivery", expectedUrl:string, expectedOwner?:string) {
 if(!isDirectOrderJson(response,expectedUrl)||!matchesSelfReceipt(data,expectedOwner)||!object(data))return false;
 const code=stage==="delivery"?data.otpCode:data.pickupCode;
 return data.ok===true && nonempty(bookingId) && data.bookingId===bookingId && data.stage===stage
   && typeof code==="string" && /^\d{6}$/.test(code)
   && (stage==="delivery"?data.pickupCode===undefined:data.otpCode===undefined);
}

export function isOpenOrder(order: CustomerOrder) {
  return paymentReviewHeld(order)||(!isTestPaymentStatus(order.paymentStatus)&&!["COMPLETED", "CANCELLED"].includes(order.status));
}

export function customerOrderLine(order: CustomerOrder): string {
  if(order.paymentReview==="REFUND_REVIEW")return REVIEW_REFUND_MESSAGE;
  if(order.paymentReview==="HELD")return REVIEW_PAYMENT_MESSAGE;
  if(order.paymentStatus==="TEST_PAID")return TEST_PAYMENT_MESSAGE;
  if(order.paymentStatus==="TEST_REFUNDED")return TEST_REFUND_MESSAGE;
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
      default: return order.merchantStatus === "PREPARING" ? "The store is preparing your order." : "Paid. Waiting for the store to confirm readiness.";
      case "ARRIVED": return canConfirmCollection(order) ? "Your order is ready to collect." : "Waiting for the store to confirm collection readiness.";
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
    case "READY": return order.fulfillment === "delivery" ? "Your order is ready. Finding an Admiral to bring it." : "Waiting for the store to confirm collection readiness.";
    default: return "Paid. Waiting for the store to accept.";
  }
}
