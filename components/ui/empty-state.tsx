import Link from "next/link";
import { buttonClassName } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function EmptyState({
  title,
  description,
  primaryHref,
  primaryLabel,
  secondaryHref,
  secondaryLabel,
  className,
}: {
  title: string;
  description?: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "card-surface flex flex-col items-center px-6 py-12 text-center sm:py-14",
        className,
      )}
    >
      <div className="mb-4 h-12 w-12 rounded-2xl border border-dashed border-foreground/15 bg-foreground/[0.03]" />
      <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
      {description && (
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
          {description}
        </p>
      )}
      {(primaryHref || secondaryHref) && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {primaryHref && primaryLabel && (
            <Link href={primaryHref} className={buttonClassName()}>
              {primaryLabel}
            </Link>
          )}
          {secondaryHref && secondaryLabel && (
            <Link href={secondaryHref} className={buttonClassName({ variant: "outline" })}>
              {secondaryLabel}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
