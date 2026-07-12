import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Official brand assets from https://www.nowww.co.za only.
 * - /nowww-logo.png  → hero / lockup (nowww-final-logo)
 * - /nowww-icon.png  → mark / favicon source (nowww-icon)
 */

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

/** Full horizontal logo as used in the nowww.co.za hero */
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

export function Logo({
  size = 44,
  showWordmark = true,
  href = "/",
  className,
}: {
  size?: number;
  showWordmark?: boolean;
  href?: string;
  className?: string;
}) {
  // Nav: official icon + text label (text only for accessibility, not a custom mark)
  if (showWordmark) {
    return (
      <Link
        href={href}
        className={cn(
          "inline-flex items-center gap-3 outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-xl",
          className,
        )}
      >
        <LogoMark size={size} priority />
        <span className="text-2xl font-bold tracking-tighter text-white">
          nowww
        </span>
      </Link>
    );
  }

  return (
    <Link href={href} className={cn("inline-flex", className)}>
      <LogoMark size={size} priority />
    </Link>
  );
}

/** Hero lockup — exact logo file from www.nowww.co.za (enlarged) */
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
