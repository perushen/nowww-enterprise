"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Car, Package, ShoppingBag, Sparkles } from "lucide-react";

const events = [
  { icon: Car, text: "Sipho booked a ride to King Shaka", city: "Durban" },
  { icon: ShoppingBag, text: "Amahle ordered weekend braai kit", city: "Umhlanga" },
  { icon: Package, text: "Parcel en route to Ballito", city: "KZN North" },
  { icon: Sparkles, text: "Grok planned dinner for 6", city: "Westville" },
  { icon: Car, text: "Lerato is 3 min from pickup", city: "Berea" },
  { icon: Package, text: "Pharmacy script delivered", city: "Musgrave" },
  { icon: ShoppingBag, text: "Weekly essentials cart locked", city: "Hillcrest" },
  { icon: Sparkles, text: "Multi-service: ride + groceries", city: "Durban" },
] as const;

/** Live social-proof ticker - cycles realistic network activity */
export function LiveFeed({ className = "" }: { className?: string }) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % events.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, [reduce]);

  const event = events[index];
  const Icon = event.icon;

  return (
    <div
      className={`mx-auto flex h-10 max-w-md items-center justify-center overflow-hidden rounded-full border border-white/10 bg-white/[0.04] px-4 backdrop-blur-md ${className}`}
      aria-live="polite"
    >
      <span className="relative mr-2.5 flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
      </span>
      <div className="relative h-5 flex-1 overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div
            key={index}
            initial={reduce ? false : { y: 14, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduce ? undefined : { y: -14, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-x-0 flex items-center gap-2 text-xs text-zinc-300 sm:text-sm"
          >
            <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">
              <span className="text-white">{event.text}</span>
              <span className="text-zinc-600"> · </span>
              <span className="text-zinc-500">{event.city}</span>
            </span>
          </motion.div>
        </AnimatePresence>
      </div>
      <span className="ml-2 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-primary/80">
        Live
      </span>
    </div>
  );
}
