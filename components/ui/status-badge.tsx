import { cn } from "@/lib/utils";

const tones: Record<string, string> = {
  PENDING: "bg-amber-500/15 text-amber-300 ring-amber-500/20",
  ASSIGNED: "bg-sky-500/15 text-sky-300 ring-sky-500/20",
  IN_PROGRESS: "bg-primary/15 text-primary ring-primary/25",
  ARRIVED: "bg-violet-500/15 text-violet-300 ring-violet-500/20",
  COMPLETED: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/20",
  CANCELLED: "bg-red-500/15 text-red-300 ring-red-500/20",
  UNPAID: "bg-amber-500/15 text-amber-300 ring-amber-500/20",
  PAID: "bg-primary/15 text-primary ring-primary/25",
  FAILED: "bg-red-500/15 text-red-300 ring-red-500/20",
  REFUNDED: "bg-zinc-500/15 text-zinc-400 ring-zinc-500/20",
  default: "bg-white/8 text-zinc-300 ring-white/10",
};

export function StatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const key = status?.toUpperCase?.() || "default";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ring-1 ring-inset",
        tones[key] || tones.default,
        className,
      )}
    >
      {status}
    </span>
  );
}
