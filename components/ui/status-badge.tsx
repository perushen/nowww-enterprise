import { cn } from "@/lib/utils";
const labels: Record<string, string> = { PENDING: "Pending", ASSIGNED: "Admiral assigned", IN_PROGRESS: "In progress", ARRIVED: "Arrived", COMPLETED: "Completed", CANCELLED: "Cancelled", UNPAID: "Unpaid", PAID: "Paid", FAILED: "Failed", REFUNDED: "Refunded",TEST_PAID:"Test receipt",TEST_REFUNDED:"Test refund", PAYMENT_REVIEW:"Payment review",REFUND_REVIEW:"Refund review" };
/** "PAID" → "Paid". Unknown values are shown as recorded, not hidden. */
export function statusLabel(status: string) {
  return labels[status] || status;
}
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const caution = ["FAILED", "CANCELLED"].includes(status);
  const waiting = ["PENDING", "UNPAID","PAYMENT_REVIEW","REFUND_REVIEW"].includes(status);
  return <span className={cn("status-badge", caution ? "status-danger" : waiting ? "status-waiting" : "status-standard", className)}>{statusLabel(status)}</span>;
}
