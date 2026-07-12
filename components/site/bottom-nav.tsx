"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Utensils, Car, ClipboardList, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const tabs = [
  { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
  {
    href: "/agent",
    label: "Agent",
    icon: MessageCircle,
    match: (p: string) => p.startsWith("/agent"),
  },
  {
    href: "/ride",
    label: "Ride",
    icon: Car,
    match: (p: string) => p.startsWith("/ride"),
  },
  {
    href: "/feed",
    label: "Feed",
    icon: Utensils,
    match: (p: string) => p.startsWith("/feed"),
  },
  {
    href: "/orders",
    label: "Orders",
    icon: ClipboardList,
    match: (p: string) => p.startsWith("/orders") || p.startsWith("/order"),
  },
];

export function BottomNav() {
  const pathname = usePathname();
  if (pathname.startsWith("/admin") || pathname.startsWith("/auth")) {
    return null;
  }

  return (
    <div className="dock-float md:hidden">
      <nav className="glass-nav mx-auto grid max-w-md grid-cols-5 gap-0.5 rounded-full p-1.5">
        {tabs.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "relative flex flex-col items-center gap-0.5 rounded-full px-1 py-2 text-[10px] font-medium transition",
                active ? "text-primary" : "text-zinc-500 hover:text-zinc-300",
              )}
            >
              {active && (
                <span
                  aria-hidden
                  className="absolute inset-0 rounded-full bg-primary/12"
                />
              )}
              <Icon
                className={cn("relative h-5 w-5", active && "stroke-[2.25]")}
              />
              <span className="relative">{label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
