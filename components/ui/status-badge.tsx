import { cn } from "@/lib/utils";
const labels: Record<string, string> = { PENDING: "Pending", ASSIGNED: "General assigned", IN_PROGRESS: "In progress", ARRIVED: "Arrived", COMPLETED: "Completed", CANCELLED: "Cancelled", UNPAID: "Unpaid", PAID: "Paid", FAILED: "Failed", REFUNDED: "Refunded" };
/** "PAID" → "Paid". Unknown values are shown as recorded, not hidden. */
export function statusLabel(status: string) {
  return labels[status] || status;
}
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const caution = ["FAILED", "CANCELLED"].includes(status);
  const waiting = ["PENDING", "UNPAID"].includes(status);
  return <span className={cn("status-badge", caution ? "status-danger" : waiting ? "status-waiting" : "status-standard", className)}>{statusLabel(status)}</span>;
}
