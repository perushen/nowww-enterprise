"use client";

import { useRef, useState, type ReactNode, type MouseEvent } from "react";
import { cn } from "@/lib/utils";

/** Card with cursor spotlight border glow */
export function SpotlightCard({
  children,
  className,
  as: Tag = "div",
  href,
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "a";
  href?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [pos, setPos] = useState({ x: 50, y: 50 });
  const [hover, setHover] = useState(false);

  function onMove(e: MouseEvent) {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: ((e.clientX - r.left) / r.width) * 100,
      y: ((e.clientY - r.top) / r.height) * 100,
    });
  }

  const style = {
    background: hover
      ? `radial-gradient(420px circle at ${pos.x}% ${pos.y}%, rgb(0 255 159 / 0.14), transparent 45%)`
      : undefined,
  };

  const classes = cn(
    "group relative overflow-hidden rounded-3xl border border-foreground/10 transition duration-200",
    "hover:border-primary/35",
    className,
  );

  if (Tag === "a" && href) {
    return (
      <a
        ref={ref as React.RefObject<HTMLAnchorElement>}
        href={href}
        className={classes}
        onMouseMove={onMove}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={style}
        />
        <div className="relative">{children}</div>
      </a>
    );
  }

  return (
    <div
      ref={ref as React.RefObject<HTMLDivElement>}
      className={classes}
      onMouseMove={onMove}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={style}
      />
      <div className="relative">{children}</div>
    </div>
  );
}
