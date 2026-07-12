import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Official brand assets from https://www.nowww.co.za only.
 * - /nowww-logo.png  → main logo everywhere (hero, nav, portals, admin)
 * - /nowww-icon.png  → favicon / app icon only
 */

/** Small square mark — favicon source / tight spaces only */
export function LogoMark({
  size = 44,
  className,
  priority = false,
}: {
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src="/nowww-icon.png"
      alt="nowww"
      width={size}
      height={size}
      className={cn("shrink-0 rounded-[22%] object-cover", className)}
      priority={priority}
    />
  );
}

/** Full horizontal logo (nowww-logo.png) — primary brand mark */
export function LogoHero({
  className,
  width = 360,
  height = 120,
  priority = true,
}: {
  className?: string;
  width?: number;
  height?: number;
  priority?: boolean;
}) {
  return (
    <Image
      src="/nowww-logo.png"
      alt="nowww"
      width={width}
      height={height}
      className={cn("h-auto w-auto object-contain", className)}
      priority={priority}
    />
  );
}

/**
 * Main logo for menu bar, portals, admin, etc.
 * Always uses the same hero file: /nowww-logo.png
 */
export function Logo({
  /** Visual height in px (navbar ~36, compact ~28) */
  height = 36,
  href = "/",
  className,
  /** @deprecated No longer used — full logo always includes wordmark */
  showWordmark: _showWordmark = true,
  /** @deprecated Prefer `height` — maps old icon size to logo height */
  size,
}: {
  height?: number;
  href?: string;
  className?: string;
  showWordmark?: boolean;
  size?: number;
}) {
  const h = size ? Math.round(size * 0.82) : height;
  const w = Math.round(h * 3.2);

  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-lg",
        className,
      )}
      aria-label="nowww home"
    >
      <Image
        src="/nowww-logo.png"
        alt="nowww"
        width={w}
        height={h}
        className="w-auto object-contain object-left"
        style={{ height: h }}
        priority
      />
    </Link>
  );
}

/** Hero lockup — large centered logo on landing / join */
export function LogoLockup({ className }: { className?: string }) {
  return (
    <div className={cn("flex justify-center", className)}>
      <LogoHero
        className="h-20 w-auto sm:h-24 md:h-28 lg:h-32"
        width={420}
        height={140}
      />
    </div>
  );
}
