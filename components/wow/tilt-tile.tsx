"use client";

import Link from "next/link";
import {
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/** 3D tilt interactive tile for service chips */
export function TiltTile({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLAnchorElement>(null);
  const reduce = useReducedMotion();
  const [style, setStyle] = useState<CSSProperties>({});

  function onMove(e: MouseEvent) {
    if (reduce || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    const rx = (py - 0.5) * -12;
    const ry = (px - 0.5) * 14;
    setStyle({
      transform: `perspective(700px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-2px) scale(1.03)`,
    });
  }

  function onLeave() {
    setStyle({
      transform: "perspective(700px) rotateX(0deg) rotateY(0deg) translateY(0) scale(1)",
    });
  }

  return (
    <Link
      ref={ref}
      href={href}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      className={cn(
        "block will-change-transform transition-transform duration-150 ease-out",
        className,
      )}
      style={style}
    >
      {children}
    </Link>
  );
}
