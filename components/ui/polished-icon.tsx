import type { LucideIcon } from "lucide-react";

/** One clear glyph, with the same quiet tonal frame across the platform. */
export function PolishedIcon({ icon: Icon, tone = "mint", className = "" }: { icon: LucideIcon; tone?: string; className?: string }) {
  return <span className={`sculpted-icon tone-${tone} ${className}`} aria-hidden="true">
    <span className="sculpted-icon-body"><Icon className="sculpted-icon-glyph" strokeWidth={1.7} /></span>
  </span>;
}
