"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const COLORS = ["#00ff9f", "#33ffb2", "#a7f3d0", "#ffffff", "#6ee7b7", "#34d399"];

/** Confetti burst for booking success moments */
export function SuccessBurst({ active = true }: { active?: boolean }) {
  const reduce = useReducedMotion();
  const [show, setShow] = useState(active);

  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        id: i,
        x: (Math.random() - 0.5) * 360,
        y: -(80 + Math.random() * 220),
        r: Math.random() * 360,
        s: 0.5 + Math.random() * 0.9,
        color: COLORS[i % COLORS.length],
        delay: Math.random() * 0.12,
        w: 4 + Math.random() * 6,
        h: 8 + Math.random() * 10,
      })),
    [],
  );

  useEffect(() => {
    if (!active || reduce) return;
    setShow(true);
    const t = window.setTimeout(() => setShow(false), 2200);
    return () => window.clearTimeout(t);
  }, [active, reduce]);

  if (reduce || !show) return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      {pieces.map((p) => (
        <motion.span
          key={p.id}
          className="absolute left-1/2 top-1/3 rounded-sm"
          style={{
            width: p.w,
            height: p.h,
            background: p.color,
            boxShadow: `0 0 8px ${p.color}66`,
          }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0 }}
          animate={{
            x: p.x,
            y: p.y + 280,
            opacity: [1, 1, 0],
            rotate: p.r,
            scale: p.s,
          }}
          transition={{
            duration: 1.5,
            delay: p.delay,
            ease: [0.16, 1, 0.3, 1],
          }}
        />
      ))}
    </div>
  );
}
