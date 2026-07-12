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
    "bg-primary text-black shadow-[0_0_0_1px_rgb(0_255_159/0.25),0_8px_24px_-10px_rgb(0_255_159/0.55)] hover:bg-[#33ffb2] hover:shadow-[0_0_28px_-8px_rgb(0_255_159/0.7)] active:scale-[0.98]",
  outline:
    "border border-white/15 bg-white/[0.02] text-white hover:bg-white/[0.06] hover:border-white/25 active:scale-[0.98]",
  ghost: "bg-transparent text-white hover:bg-white/[0.06] active:scale-[0.98]",
  secondary:
    "bg-white/10 text-white hover:bg-white/15 active:scale-[0.98]",
};

const sizeClasses: Record<ButtonSize, string> = {
  default: "h-10 px-4 py-2 text-sm",
  sm: "h-8 px-3 text-xs",
  lg: "h-12 px-8 text-base",
  icon: "h-10 w-10",
};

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
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl font-semibold tracking-tight transition duration-200",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#070708]",
        "disabled:pointer-events-none disabled:opacity-45",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}
