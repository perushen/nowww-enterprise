"use client";
import { NoahMark } from "@/components/site/noah-mark";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Compass, ListChecks } from "lucide-react";
const tabs = [{ href: "/", label: "Home", icon: House }, { href: "/explore", label: "Explore", icon: Compass }, { href: "/agent", label: "Noah", icon: NoahMark }, { href: "/orders", label: "Orders", icon: ListChecks }];
export function BottomNav() {
  const path = usePathname();
  return <div className="dock-float"><nav className="mobile-dock glass-nav" aria-label="Quick navigation">{tabs.map(({ href, label, icon: Icon }) => <Link prefetch={false} key={href} href={href} aria-current={path === href || (href !== "/" && path.startsWith(href + "/")) ? "page" : undefined}><span className="dock-icon" aria-hidden="true"><Icon size={21} strokeWidth={1.7} /></span><span>{label}</span></Link>)}</nav></div>;
}
