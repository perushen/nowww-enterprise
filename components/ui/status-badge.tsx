import { cn } from "@/lib/utils";
/**
 * Every status a person can be shown, in words they would use.
 *
 * `merchantStatus` is a free String rather than an enum and was rendered raw
 * on the merchant page, so a shop owner read "AWAITING_PAYMENT" about their
 * own order. §10 of the product directive asks for precise states in plain
 * language, and that is not one.
 *
 * NOT_REQUIRED is the schema default and means this order never needed the
 * merchant to do anything -- a ride, a parcel. It is deliberately not given a
 * badge: see merchantLabel below.
 */
const labels: Record<string, string> = {
  PENDING: "Pending", ASSIGNED: "General assigned", IN_PROGRESS: "In progress",
  ARRIVED: "Arrived", COMPLETED: "Completed", CANCELLED: "Cancelled",
  UNPAID: "Unpaid", PAID: "Paid", FAILED: "Failed", REFUNDED: "Refunded",
  AWAITING_PAYMENT: "Waiting for payment", PREPARING: "Preparing",
  READY: "Ready for pickup",
};

/**
 * The merchant's own view of an order, or nothing.
 *
 * Returns null for NOT_REQUIRED so a ride does not display a shop status, and
 * for an unmapped value rather than printing it: a raw enum tells the reader
 * less than no badge does, and hides the fact that a state was added without
 * words for it.
 */
export function merchantLabel(status: string | undefined | null): string | null {
  if (!status || status === "NOT_REQUIRED") return null;
  return labels[status] ?? null;
}
/**
 * A state nobody wrote words for, made readable rather than shouted.
 *
 * Every value of BookingStatus and PaymentStatus is in `labels`, so this runs
 * only when a new one is added. Printing the enum raw put SCREAMING_SNAKE_CASE
 * in front of a customer; this at least reads as a sentence while the missing
 * label is noticed.
 */
function humanise(status: string): string {
  const words = status.replace(/_/g, " ").toLowerCase().trim();
  return words ? words[0].toUpperCase() + words.slice(1) : status;
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const caution = ["FAILED", "CANCELLED"].includes(status);
  const waiting = ["PENDING", "UNPAID", "AWAITING_PAYMENT"].includes(status);
  return <span className={cn("status-badge", caution ? "status-danger" : waiting ? "status-waiting" : "status-standard", className)}>{labels[status] ?? humanise(status)}</span>;
}
