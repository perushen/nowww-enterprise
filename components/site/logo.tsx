import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Official brand assets from https://www.nowww.co.za only.
 * - /nowww-logo.png  → hero / lockup (nowww-final-logo)
 * - /nowww-icon.png  → mark / favicon source (nowww-icon)
 */

export function LogoMark({
  size = 36,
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
  width = 200,
  height = 64,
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
  size = 36,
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
          "inline-flex items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-xl",
          className,
        )}
      >
        <LogoMark size={size} priority />
        <span className="text-xl font-bold tracking-tighter text-white">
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

/** Hero lockup — exact logo file from www.nowww.co.za */
export function LogoLockup({ className }: { className?: string }) {
  return (
    <div className={cn("flex justify-center", className)}>
      <LogoHero className="h-12 w-auto sm:h-14 md:h-16" width={220} height={72} />
    </div>
  );
}
