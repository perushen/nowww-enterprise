"use client";
import { NoahMark } from "@/components/site/noah-mark";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Compass, ListChecks, MessageSquare } from "lucide-react";
// Messages earns a slot rather than a place in the menu: mid-delivery, the thing
// a customer needs in one tap is the General who is standing at their gate.
const tabs = [{ href: "/", label: "Home", icon: House }, { href: "/explore", label: "Explore", icon: Compass }, { href: "/agent", label: "Noah", icon: NoahMark }, { href: "/chat", label: "Messages", icon: MessageSquare }, { href: "/orders", label: "Orders", icon: ListChecks }];
const IrisNoahIcon = () => <svg viewBox="0 0 24 24" width={21} height={21} fill="currentColor" aria-hidden="true"><path d="M12.35 4.55c2.02-1.07 4.11-.49 5.33.93 1.12 1.3.99 2.73 1.76 3.69 1.19 1.3 1.56 2.38 1.28 3.95-.51 3.19-3.44 5.06-7.49 5.41-4.64.35-8.66-.77-9.67-3.89-1.02-2.83.13-5.22 2.6-6.68 2.15-1.28 4.28-1.75 6.19-3.41Z" /></svg>;
export function BottomNav({ iris = false }: { iris?: boolean }) {
  const path = usePathname();
  return <div className="dock-float"><nav className="mobile-dock glass-nav" aria-label="Quick navigation">{tabs.map(({ href, label, icon: Icon }) => <Link prefetch={false} key={href} href={href} aria-current={path === href || (href !== "/" && path.startsWith(href + "/")) ? "page" : undefined}><span className="dock-icon" aria-hidden="true">{iris && href === "/agent" ? <IrisNoahIcon /> : <Icon size={21} strokeWidth={1.7} />}</span><span>{label}</span></Link>)}</nav></div>;
}
