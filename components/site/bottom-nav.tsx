"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Utensils, Car, Tag, ClipboardList } from "lucide-react";

const tabs = [
  { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
  {
    href: "/feed",
    label: "Feed",
    icon: Utensils,
    match: (p: string) => p.startsWith("/feed"),
  },
  {
    href: "/ride",
    label: "Ride",
    icon: Car,
    match: (p: string) => p.startsWith("/ride"),
  },
  {
    href: "/offers",
    label: "Offers",
    icon: Tag,
    match: (p: string) => p.startsWith("/offers"),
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
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-black/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-5 px-1 py-1.5">
        {tabs.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <Link
              key={href}
              href={href}
              className={[
                "flex flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-[10px] font-medium transition",
                active ? "text-primary" : "text-gray-500",
              ].join(" ")}
            >
              <Icon
                className={["h-5 w-5", active ? "stroke-[2.25]" : ""].join(" ")}
              />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
