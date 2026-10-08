import type { LucideIcon } from "lucide-react";

/** Lightweight CSS sculpture using the platform's existing icon family. */
export function PolishedIcon({ icon: Icon, tone = "mint", className = "" }: { icon: LucideIcon; tone?: string; className?: string }) {
  return <span className={`sculpted-icon tone-${tone} ${className}`} aria-hidden="true">
    <span className="sculpted-icon-shadow" />
    <span className="sculpted-icon-body"><Icon className="sculpted-icon-etch" /><Icon className="sculpted-icon-glyph" /></span>
  </span>;
}
