"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Car, MapPin } from "lucide-react";
import Image from "next/image";

/** Premium device mock using real brand assets + live UI language */
export function ProductFrame() {
  const reduce = useReducedMotion();

  return (
    <div className="relative mx-auto w-full max-w-[280px] sm:max-w-[300px]">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-8 rounded-full bg-primary/15 blur-3xl"
      />
      <motion.div
        className="device-frame relative"
        initial={reduce ? false : { opacity: 0, y: 28, rotateX: 8 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
        style={{ transformStyle: "preserve-3d" }}
      >
        <div className="device-notch" />
        <div className="device-frame-inner relative aspect-[9/18.5]">
          {/* Status bar */}
          <div className="flex items-center justify-between px-5 pt-8 text-[10px] text-muted">
            <span>9:41</span>
            <span className="flex gap-1">
              <span className="h-1.5 w-3 rounded-sm bg-zinc-600" />
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-600" />
            </span>
          </div>

          <div className="px-4 pt-4">
            <div className="mb-4 flex justify-center">
              <Image
                src="/nowww-logo.png"
                alt="nowww"
                width={140}
                height={46}
                className="h-8 w-auto object-contain"
              />
            </div>

            <p className="mb-2 text-center text-[10px] font-medium text-primary">
              Choose your location
            </p>
            <p className="mb-4 text-center text-lg font-bold tracking-tight text-foreground">
              What do you need?
            </p>

            {/* Mini omnibar */}
            <div className="mb-3 flex items-center gap-2 rounded-full border border-foreground/10 bg-foreground/[0.04] px-3 py-2.5">
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-primary/20 text-[7px] font-bold text-primary">
                AI
              </span>
              <span className="truncate text-[11px] text-muted">
                Ride to King Shaka Airport
              </span>
            </div>

            {/* Service row */}
            <div className="mb-4 grid grid-cols-4 gap-1.5">
              {["Ride", "Food", "Send", "More"].map((label, i) => (
                <div
                  key={label}
                  className="flex flex-col items-center gap-1 rounded-xl border border-foreground/[0.06] bg-foreground/[0.03] py-2"
                >
                  <span
                    className={[
                      "flex h-7 w-7 items-center justify-center rounded-lg text-[10px]",
                      i === 0
                        ? "bg-primary text-primary-foreground"
                        : "bg-primary/12 text-primary",
                    ].join(" ")}
                  >
                    {i === 0 ? (
                      <Car className="h-3.5 w-3.5" />
                    ) : (
                      label[0]
                    )}
                  </span>
                  <span className="text-[9px] text-muted">{label}</span>
                </div>
              ))}
            </div>

            {/* Active trip card */}
            <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/15 to-transparent p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                  Active ride
                </span>
                <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[9px] font-semibold text-primary">
                  4 min
                </span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <div>
                  <p className="text-[11px] font-medium text-foreground">
                    King Shaka Airport
                  </p>
                  <p className="text-[10px] text-muted">
                    Sipho is on the way
                  </p>
                </div>
              </div>
              {/* Fake map strip */}
              <div className="relative mt-3 h-16 overflow-hidden rounded-xl border border-foreground/5 bg-surface">
                <div
                  aria-hidden
                  className="absolute inset-0 opacity-40"
                  style={{
                    backgroundImage:
                      "linear-gradient(rgb(0 255 159 / 0.08) 1px, transparent 1px), linear-gradient(90deg, rgb(0 255 159 / 0.08) 1px, transparent 1px)",
                    backgroundSize: "16px 16px",
                  }}
                />
                {!reduce && (
                  <motion.div
                    className="absolute h-2.5 w-2.5 rounded-full bg-primary shadow-[0_0_12px_rgb(0_255_159)]"
                    animate={{ left: ["18%", "72%"], top: ["60%", "30%"] }}
                    transition={{
                      duration: 4.5,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }}
                  />
                )}
                <div className="absolute left-[70%] top-[28%] h-2 w-2 rounded-full bg-foreground" />
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
