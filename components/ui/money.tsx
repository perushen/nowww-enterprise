import { formatZar } from "@/lib/utils";
import { cn } from "@/lib/utils";

/** CFO-grade currency display in ZAR */
export function Money({
  amount,
  className,
  size = "md",
  muted = false,
}: {
  amount: number;
  className?: string;
  size?: "sm" | "md" | "lg";
  muted?: boolean;
}) {
  return (
    <span
      className={cn(
        "tabular-nums tracking-tight",
        size === "sm" && "text-sm font-semibold",
        size === "md" && "text-base font-bold",
        size === "lg" && "text-2xl font-bold sm:text-3xl",
        muted ? "text-zinc-400" : "text-primary",
        className,
      )}
    >
      {formatZar(amount)}
    </span>
  );
}
