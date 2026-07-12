import Link from "next/link";
import { cn } from "@/lib/utils";

/** Official nowww mark + wordmark (SVG — crisp at any size) */
export function LogoMark({
  size = 36,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden
    >
      <defs>
        <linearGradient
          id="nowwwMarkG"
          x1="8"
          y1="8"
          x2="56"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#5dffc0" />
          <stop offset="1" stopColor="#00ff9f" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#0a0a0a" />
      <rect
        x="1.25"
        y="1.25"
        width="61.5"
        height="61.5"
        rx="14.75"
        stroke="url(#nowwwMarkG)"
        strokeWidth="1.5"
        fill="none"
        opacity="0.9"
      />
      <path
        d="M16 46 V20 L28 40 L40 20 V46"
        stroke="url(#nowwwMarkG)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <path
        d="M46 46 V28"
        stroke="url(#nowwwMarkG)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="46" cy="21" r="3" fill="#00ff9f" />
    </svg>
  );
}

export function LogoWordmark({
  className,
  size = "md",
}: {
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const scale =
    size === "lg" ? "text-3xl" : size === "sm" ? "text-lg" : "text-xl";
  return (
    <span
      className={cn(
        "font-bold tracking-tighter leading-none select-none",
        scale,
        className,
      )}
    >
      <span className="text-white">now</span>
      <span className="text-primary">ww</span>
    </span>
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
  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        className,
      )}
    >
      <LogoMark
        size={size}
        className="transition duration-300 group-hover:scale-[1.03] group-hover:shadow-[0_0_24px_-6px_var(--primary)]"
      />
      {showWordmark && <LogoWordmark />}
    </Link>
  );
}

/** Full horizontal lockup for heroes */
export function LogoLockup({ className }: { className?: string }) {
  return (
    <div className={cn("inline-flex items-center gap-3", className)}>
      <LogoMark size={48} />
      <div className="text-left">
        <LogoWordmark size="lg" />
        <p className="mt-0.5 text-[11px] font-medium tracking-[0.18em] text-muted uppercase">
          Anything · Anytime · Anywhere
        </p>
      </div>
    </div>
  );
}
