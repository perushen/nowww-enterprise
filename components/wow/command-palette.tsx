"use client";
import pilot from "@/components/site/pilot-visuals.module.css";
import { isPilotDiscoveryCommand, NOT_IN_PILOT } from "@/lib/pilot-discovery-scope";
import { parseRideIntent, rideIntentHref } from "@/lib/ride/intent";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Car, Utensils, Package, Tag, ClipboardList, Users, Store, LayoutDashboard, Search, LogIn, Home, MessageCircle } from "lucide-react";
const items = [
  { label: "Home", href: "/", icon: Home, group: "Navigate" },
  { label: "Talk to Noah", href: "/agent", icon: MessageCircle, group: "Navigate" },
  { label: "Book a ride", href: "/ride", icon: Car, group: "Services" },
  { label: "Food & groceries", href: "/explore", icon: Utensils, group: "Services" },
  { label: "Rides", href: "/ride", icon: Package, group: "Services" },
  { label: "Feed / Food", href: "/explore", icon: Package, group: "Services" },
  { label: "Groceries", href: "/explore/grocery", icon: Package, group: "Services" },
  { label: "Liquor (18+)", href: "/explore/grocery", icon: Package, group: "Services" },
  { label: "Fashion", href: "/explore/fashion", icon: Package, group: "Services" },
  { label: "Beauty", href: "/explore/beauty", icon: Package, group: "Services" },
  { label: "Pharmacy", href: "/explore/pharmacy", icon: Package, group: "Services" },
  { label: "Delivery & errands", href: "/explore/mobility", icon: Package, group: "Services" },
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
  { label: "Admiral onboarding", href: "/onboard/driver", icon: Car, group: "Onboard" },
  { label: "Merchant onboarding", href: "/onboard/merchant", icon: Store, group: "Onboard" },
  { label: "Admin", href: "/admin", icon: LayoutDashboard, group: "Portals" },
  { label: "Join / sign in", href: "/join", icon: LogIn, group: "Account" },
] as const;


export function CommandPalette() {
 const router = useRouter(), dialog = useRef<HTMLDialogElement>(null);
 const [query, setQuery] = useState("");
 const ride = parseRideIntent(query);
 const filtered = useMemo(() => items.filter(i => (i.label+" "+i.group).toLowerCase().includes(query.toLowerCase())),[query]);
 useEffect(() => { const open = () => { setQuery(""); dialog.current?.showModal(); }; const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (dialog.current?.open) dialog.current.close(); else open(); } }; window.addEventListener("keydown",key); window.addEventListener("nowww:open-cmdk",open); return () => { window.removeEventListener("keydown",key); window.removeEventListener("nowww:open-cmdk",open); }; },[]);
 return <dialog ref={dialog} className="product-dialog command-dialog" aria-label="Search NOWWW" onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}><header className="flex items-center gap-3 mb-4"><Search size={18}/><label className="sr-only" htmlFor="command-search">Search NOWWW</label><input id="command-search" className="input-field" value={query} onChange={e=>setQuery(e.target.value)} autoFocus placeholder="Search rides, food, portals…" onKeyDown={e=>{if(e.key==="Enter"&&(ride||filtered[0])){dialog.current?.close();router.push(ride?rideIntentHref(ride):filtered[0].href);}}}/><button className="icon-button" aria-label="Close search" onClick={()=>dialog.current?.close()}>×</button></header>{ride&&<button className={"action-secondary w-full mb-3 " + pilot.muted} onClick={()=>{dialog.current?.close();router.push(rideIntentHref(ride));}}>Start a ride{ride.destination?" to "+ride.destination:""} <small className={pilot.note}>{NOT_IN_PILOT}</small></button>}<ul className="max-h-[50vh] overflow-auto">{filtered.map(i=><li key={i.label}><button className={"flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-primary/10" + (isPilotDiscoveryCommand(i.label) ? "" : " " + pilot.muted)} onClick={()=>{dialog.current?.close();router.push(i.href);}}><i.icon size={18}/><span className="flex-1">{i.label}</span><small className={pilot.note}>{isPilotDiscoveryCommand(i.label) ? i.group : NOT_IN_PILOT}</small></button></li>)}</ul>{!filtered.length&&!ride&&<p className="text-muted py-6">No matches. Try another word.</p>}<p className="text-xs text-muted mt-4">Tab to browse · Enter to open · Escape to close</p></dialog>;
}
