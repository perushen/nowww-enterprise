"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Car,
  Utensils,
  Package,
  Tag,
  ClipboardList,
  Users,
  Store,
  LayoutDashboard,
  Search,
  LogIn,
  Home,
  MessageCircle,
} from "lucide-react";

const items = [
  { label: "Home", href: "/", icon: Home, group: "Navigate" },
  { label: "Talk to Noah", href: "/agent", icon: MessageCircle, group: "Navigate" },
  { label: "Book a ride", href: "/ride", icon: Car, group: "Services" },
  { label: "Food & groceries", href: "/feed", icon: Utensils, group: "Services" },
  { label: "Rides", href: "/ride", icon: Package, group: "Services" },
  { label: "Feed / Food", href: "/feed", icon: Package, group: "Services" },
  { label: "Groceries", href: "/category/grocery", icon: Package, group: "Services" },
  { label: "Liquor (18+)", href: "/category/liquor", icon: Package, group: "Services" },
  { label: "Cannabis (18+)", href: "/category/cannabis", icon: Package, group: "Services" },
  { label: "Fashion", href: "/category/fashion", icon: Package, group: "Services" },
  { label: "Beauty", href: "/category/beauty", icon: Package, group: "Services" },
  { label: "Pharmacy", href: "/category/pharmacy", icon: Package, group: "Services" },
  { label: "Delivery & errands", href: "/category/delivery", icon: Package, group: "Services" },
  { label: "Stay / Hotels", href: "/order?type=HOTEL", icon: Package, group: "Services" },
  { label: "Fly", href: "/order?type=FLIGHT", icon: Package, group: "Services" },
  { label: "List your business", href: "/onboard/merchant", icon: Package, group: "Onboard" },
  { label: "New order", href: "/order", icon: Package, group: "Services" },
  { label: "Offers", href: "/offers", icon: Tag, group: "Services" },
  { label: "My orders", href: "/orders", icon: ClipboardList, group: "Services" },
  { label: "Customer portal", href: "/customer", icon: Users, group: "Portals" },
  { label: "Driver portal", href: "/driver", icon: Car, group: "Portals" },
  { label: "Merchant portal", href: "/merchant", icon: Store, group: "Portals" },
  { label: "Customer onboarding", href: "/onboard/customer", icon: Users, group: "Onboard" },
  { label: "General onboarding", href: "/onboard/driver", icon: Car, group: "Onboard" },
  { label: "Merchant onboarding", href: "/onboard/merchant", icon: Store, group: "Onboard" },
  { label: "Admin", href: "/admin", icon: LayoutDashboard, group: "Portals" },
  { label: "Join / sign in", href: "/join", icon: LogIn, group: "Account" },
] as const;

/** Global Cmd/Ctrl+K command palette */
export function CommandPalette() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [...items];
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        i.href.includes(q),
    );
  }, [query]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("nowww:open-cmdk", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("nowww:open-cmdk", onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActive(0);
    }
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && filtered[active]) {
      e.preventDefault();
      go(filtered[active].href);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-sm"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
        >
          <motion.div
            role="dialog"
            aria-modal
            aria-label="Command palette"
            className="glass-nav w-full max-w-lg overflow-hidden rounded-3xl shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9)]"
            initial={reduce ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
              <Search className="h-4 w-4 text-primary" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search rides, food, portals…"
                className="h-9 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500"
              />
              <kbd className="hidden rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-500 sm:inline">
                ESC
              </kbd>
            </div>
            <ul className="max-h-[50vh] overflow-y-auto p-2">
              {filtered.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-zinc-500">
                  No matches
                </li>
              )}
              {filtered.map((item, i) => {
                const Icon = item.icon;
                const isActive = i === active;
                return (
                  <li key={item.href + item.label}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => go(item.href)}
                      className={[
                        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition",
                        isActive
                          ? "bg-primary/15 text-white"
                          : "text-zinc-300 hover:bg-white/5",
                      ].join(" ")}
                    >
                      <span
                        className={[
                          "flex h-8 w-8 items-center justify-center rounded-lg",
                          isActive
                            ? "bg-primary text-black"
                            : "bg-white/5 text-primary",
                        ].join(" ")}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="flex-1 font-medium">{item.label}</span>
                      <span className="text-[11px] text-zinc-600">
                        {item.group}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-white/10 px-4 py-2 text-[11px] text-zinc-600">
              <span className="text-zinc-400">↑↓</span> navigate ·{" "}
              <span className="text-zinc-400">↵</span> open ·{" "}
              <span className="text-zinc-400">esc</span> close
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
