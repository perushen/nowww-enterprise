"use client";

import { motion, useReducedMotion } from "framer-motion";

/** Mini animated network map - city nodes with pulse routes */
export function NetworkPulse({ className = "" }: { className?: string }) {
  const reduce = useReducedMotion();

  const nodes = [
    { x: 18, y: 55, r: 5 },
    { x: 38, y: 32, r: 6 },
    { x: 55, y: 58, r: 7 },
    { x: 72, y: 28, r: 5 },
    { x: 85, y: 62, r: 4 },
  ];

  const edges: [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [2, 4],
    [0, 2],
    [1, 3],
  ];

  return (
    <div
      className={`relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-primary/10 via-black/40 to-transparent ${className}`}
    >
      <svg
        viewBox="0 0 100 80"
        className="h-full w-full"
        aria-hidden
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="edgeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#00ff9f" stopOpacity="0.1" />
            <stop offset="50%" stopColor="#00ff9f" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#00ff9f" stopOpacity="0.1" />
          </linearGradient>
        </defs>

        {edges.map(([a, b], i) => {
          const n1 = nodes[a];
          const n2 = nodes[b];
          return (
            <g key={i}>
              <line
                x1={n1.x}
                y1={n1.y}
                x2={n2.x}
                y2={n2.y}
                stroke="url(#edgeGrad)"
                strokeWidth="0.4"
              />
              {!reduce && (
                <motion.circle
                  r="0.9"
                  fill="#00ff9f"
                  initial={{
                    cx: n1.x,
                    cy: n1.y,
                    opacity: 0,
                  }}
                  animate={{
                    cx: [n1.x, n2.x],
                    cy: [n1.y, n2.y],
                    opacity: [0, 1, 0],
                  }}
                  transition={{
                    duration: 2.4 + i * 0.25,
                    repeat: Infinity,
                    ease: "easeInOut",
                    delay: i * 0.35,
                  }}
                />
              )}
            </g>
          );
        })}

        {nodes.map((n, i) => (
          <g key={i}>
            {!reduce && (
              <motion.circle
                cx={n.x}
                cy={n.y}
                r={n.r}
                fill="none"
                stroke="#00ff9f"
                strokeWidth="0.3"
                initial={{ opacity: 0.3, scale: 1 }}
                animate={{ opacity: [0.15, 0.5, 0.15], scale: [1, 1.8, 1] }}
                transition={{
                  duration: 2.2,
                  repeat: Infinity,
                  delay: i * 0.3,
                }}
                style={{ transformOrigin: `${n.x}px ${n.y}px` }}
              />
            )}
            <circle cx={n.x} cy={n.y} r={n.r * 0.35} fill="#00ff9f" />
          </g>
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#070708] via-[#070708]/40 to-transparent p-5 pt-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
          Live network
        </p>
        <p className="mt-1 text-sm text-zinc-300">
          Drivers, merchants and orders syncing across KZN
        </p>
      </div>
    </div>
  );
}
