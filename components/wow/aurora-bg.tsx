"use client";

import { motion, useReducedMotion } from "framer-motion";

/** Animated mesh orbs behind the hero - pure CSS transforms for perf */
export function AuroraBg() {
  const reduce = useReducedMotion();

  if (reduce) {
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-20%] h-[480px] w-[720px] -translate-x-1/2 rounded-full bg-primary/[0.08] blur-[100px]" />
      </div>
    );
  }

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <motion.div
        className="absolute -left-[10%] top-[-15%] h-[420px] w-[420px] rounded-full bg-primary/20 blur-[100px]"
        animate={{
          x: [0, 80, -40, 0],
          y: [0, 40, 80, 0],
          scale: [1, 1.15, 0.95, 1],
        }}
        transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute right-[-5%] top-[5%] h-[360px] w-[360px] rounded-full bg-emerald-400/15 blur-[110px]"
        animate={{
          x: [0, -60, 30, 0],
          y: [0, 70, -20, 0],
          scale: [1, 0.9, 1.2, 1],
        }}
        transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute bottom-[-20%] left-1/3 h-[300px] w-[500px] rounded-full bg-teal-300/10 blur-[120px]"
        animate={{
          x: [0, 100, -50, 0],
          opacity: [0.4, 0.7, 0.5, 0.4],
        }}
        transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
      />
      {/* Soft scan line */}
      <motion.div
        className="absolute inset-x-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent"
        animate={{ top: ["0%", "100%"], opacity: [0, 0.6, 0] }}
        transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
      />
    </div>
  );
}
