import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "default" | "outline" | "ghost" | "secondary";
type ButtonSize = "default" | "sm" | "lg" | "icon";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  default:
    "bg-primary text-primary-foreground hover:opacity-90 active:scale-[0.98]",
  outline:
    "border border-foreground/12 bg-foreground/[0.03] text-foreground hover:bg-foreground/[0.07] hover:border-foreground/20 active:scale-[0.98]",
  ghost: "bg-transparent text-foreground hover:bg-foreground/[0.06] active:scale-[0.98]",
  secondary:
    "bg-foreground/[0.08] text-foreground hover:bg-foreground/[0.12] active:scale-[0.98]",
};

const sizeClasses: Record<ButtonSize, string> = {
  default: "h-11 px-5 py-2 text-sm",
  sm: "h-9 px-3.5 text-xs",
  lg: "h-12 px-8 text-[0.95rem]",
  icon: "h-11 w-11",
};

/**
 * The classes a Button wears, for a link that should look like one.
 *
 * A `Button` placed inside a `Link` nests a button inside a link: invalid HTML, two tab
 * stops for one action, and a screen reader announces "link, button". Style the
 * link itself instead: `<Link href="/" className={buttonClassName()}>Home</Link>`.
 */
export function buttonClassName({
  variant = "default",
  size = "default",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-tight transition duration-200",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-45",
    variantClasses[variant],
    sizeClasses[size],
    className,
  );
}

export function Button({
  className,
  variant = "default",
  size = "default",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClassName({ variant, size, className })}
      {...props}
    />
  );
}
