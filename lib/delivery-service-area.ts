import { assertTransportServiceArea, withinTransportServiceArea } from "@/lib/service-area";

/** Merchant deliveries retain their commerce type; fulfilment determines the
 * physical journey. Missing metadata is never evidence of test mode. */
export type DeliveryAreaBooking = {
  type: string;
  fulfillment?: string;
  pickup: unknown;
  dropoff: unknown;
  aiAgentLog: unknown;
};

function testMode(booking: DeliveryAreaBooking) {
  const meta = booking.aiAgentLog;
  return Boolean(meta && typeof meta === "object" && !Array.isArray(meta) && "testMode" in meta && meta.testMode === true);
}

export function requiresDeliveryServiceArea(booking: Pick<DeliveryAreaBooking, "type" | "fulfillment">) {
  // DELIVERY also names historical merchant food orders. An explicit counter
  // collection has no General journey; RIDE always remains physical.
  return booking.type === "RIDE" || booking.fulfillment !== "collection" && (booking.type === "DELIVERY" || booking.fulfillment === "delivery");
}

export function deliveryWithinServiceArea(booking: DeliveryAreaBooking, driver?: unknown) {
  if (!requiresDeliveryServiceArea(booking)) return true;
  const rehearsal = testMode(booking);
  return withinTransportServiceArea(booking.pickup, rehearsal) && withinTransportServiceArea(booking.dropoff, rehearsal) &&
    (driver === undefined || withinTransportServiceArea(driver, rehearsal));
}

export function assertDeliveryServiceArea(booking: DeliveryAreaBooking, driver?: unknown) {
  if (!requiresDeliveryServiceArea(booking)) return;
  assertTransportServiceArea({ pickup: booking.pickup, dropoff: booking.dropoff, testMode: testMode(booking), ...(driver === undefined ? {} : { driver }) });
}
