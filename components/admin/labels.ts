/**
 * Words for the operator desk.
 *
 * The desk used to print enum values and full cuids, which an operator on a
 * phone reads as noise. Everything here is a pure function of a booking's own
 * fields so the same order reads the same way on every admin screen, and so it
 * can be tested without rendering anything.
 */

const TYPE_LABELS: Record<string, string> = {
  DELIVERY: "Parcel delivery",
  RIDE: "Ride",
  GROCERY: "Groceries",
  HOTEL: "Hotel",
  FLIGHT: "Flight",
  PHARMACY: "Pharmacy",
  LIQUOR: "Liquor",
  CANNABIS: "Cannabis",
  FASHION: "Fashion",
  BEAUTY: "Beauty",
  OTHER: "Other",
};

/** "GROCERY" → "Groceries". Unknown values are shown as recorded, not hidden. */
export function typeLabel(type: string | null | undefined) {
  if (!type) return "Order";
  return TYPE_LABELS[type] ?? type.charAt(0) + type.slice(1).toLowerCase().replaceAll("_", " ");
}

/** The tail of a cuid is the part that differs between orders; eight characters is enough to say it aloud. */
export function shortId(id: string) {
  return id.length > 8 ? id.slice(-8) : id;
}

/** Seconds as an operator would say them: "4 min", "2 h 5 min", "3 days". */
export function ageInWords(seconds: number | null | undefined) {
  if (seconds == null || !Number.isFinite(seconds)) return "never";
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return `${Math.floor(hours / 24)} days`;
}

export type AttentionBooking = {
  status: string;
  paymentStatus?: string | null;
  merchantStatus?: string | null;
  fulfillment?: string | null;
  type?: string | null;
  driverId?: string | null;
  driver?: unknown;
};

/**
 * Why an order is on the "Needs attention" list, from its payment and merchant
 * state -- or null when nothing about it needs a person.
 *
 * The previous label was "Awaiting assignment" for anything PENDING, so an
 * unpaid checkout somebody walked away from read as a paid order no General
 * would take. Those are opposite problems with opposite responses.
 */
export function attentionLabel(b: AttentionBooking): string | null {
  const pay = b.paymentStatus ?? "UNPAID";
  if (b.status === "COMPLETED") return null;
  if (b.status === "CANCELLED") {
    // Cancelled and still holding the customer's money.
    return pay === "PAID" ? "Cancelled — refund not confirmed" : null;
  }
  if (pay === "FAILED") return "Payment failed";
  if (pay === "UNPAID" || pay === "PENDING") return "Checkout not finished (abandoned or in progress)";
  if (pay !== "PAID") return null;
  const hasDriver = Boolean(b.driverId || b.driver);
  if (b.fulfillment === "collection") {
    if (b.merchantStatus === "PENDING") return "Paid — waiting for the store to accept";
    if (b.merchantStatus === "PREPARING") return "Paid — store preparing (collection)";
    if (b.merchantStatus === "READY") return "Ready — waiting for the customer to collect";
    return null;
  }
  if (b.status !== "PENDING") return null;
  if (b.merchantStatus === "PENDING") return "Paid — waiting for the store to accept";
  if (b.merchantStatus === "PREPARING") return "Paid — store preparing";
  if (!hasDriver) return "Paid — waiting for an Admiral";
  return null;
}
