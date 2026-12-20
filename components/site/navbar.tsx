"use client";

import Link from "next/link";
import pilot from "@/components/site/pilot-visuals.module.css";
import { NOT_IN_PILOT } from "@/lib/pilot-discovery-scope";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Menu, X, Search, MessageSquare } from "lucide-react";
import { Logo } from "./logo";
import { NotificationBell } from "./notification-bell";
import { ThemeSelector } from "@/components/theme/theme-provider";
import { disableBrowserPush } from "@/lib/push/browser";
import { apiFetch } from "@/lib/store";
import { useSession } from "@/lib/store";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

const links = [{ href: "/", label: "Home" }, { href: "/agent", label: "Ask Noah" }, { href: "/explore", label: "Explore" }, { href: "/orders", label: "Your orders" }, { href: "/chat", label: "Messages" }, { href: "/rewards", label: "Rewards" }];
export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const clearSession = useSession((s) => s.clearSession);
  const [email, setEmail] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const navigationRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const isCurrent = (href: string) => pathname === href || (href !== "/" && pathname.startsWith(href + "/"));
  useEffect(() => {
    if (!menu) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!navigationRef.current?.contains(event.target as Node)) setMenu(false);
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenu(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissWithEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissWithEscape);
    };
  }, [menu]);
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    let active = true;
    void supabase.auth.getUser().then(({ data }) => { if (active) setEmail(data.user?.email ?? null); });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setEmail(session?.user?.email ?? null));
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  async function signOut() {
    await disableBrowserPush(apiFetch).catch(() => undefined); if (isSupabaseConfigured()) await createClient().auth.signOut(); clearSession(); setEmail(null); router.push("/"); router.refresh(); }
  return <div ref={navigationRef} className="nav-float-wrap">
    <header className="navigation glass-nav">
      <Logo height={22} />
      <nav aria-label="Main navigation" className="desktop-links">{links.map((item) => <Link prefetch={false} key={item.href} href={item.href} aria-current={isCurrent(item.href) ? "page" : undefined} className={item.href === "/rewards" ? pilot.muted : undefined}>{item.label}{item.href === "/rewards" && <small className={pilot.note}> {NOT_IN_PILOT}</small>}</Link>)}</nav>
      <div className="nav-actions">
        <button className="icon-button nav-search" aria-label="Search platform" onClick={() => window.dispatchEvent(new Event("nowww:open-cmdk"))}><Search size={18} aria-hidden="true" /></button>
        <ThemeSelector />
        <Link prefetch={false} href="/chat" className="icon-button nav-inbox-mobile" aria-label="Messages" title="Messages" aria-current={isCurrent("/chat") ? "page" : undefined}><MessageSquare size={18} aria-hidden /></Link>
        {email && <Link className="nav-signin" href="/profile" aria-current={isCurrent("/profile") ? "page" : undefined}>Profile</Link>}
        {email && <NotificationBell compact />}
        {email ? <button className="nav-signin" onClick={() => void signOut()}>Sign out</button> : <Link prefetch={false} className="nav-signin" href="/auth/sign-in">Sign in <ArrowUpRight size={15} aria-hidden="true" /></Link>}
        <button ref={menuButtonRef} className="icon-button menu-toggle" aria-expanded={menu} aria-controls="mobile-menu" aria-label={menu ? "Close navigation" : "Open navigation"} onClick={() => setMenu(!menu)}>{menu ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}</button>
      </div>
    </header>
    {menu && <nav id="mobile-menu" aria-label="Mobile navigation" className="mobile-menu glass-nav">{links.map((item) => <Link prefetch={false} onClick={() => setMenu(false)} href={item.href} key={item.href} aria-current={isCurrent(item.href) ? "page" : undefined} className={item.href === "/rewards" ? pilot.muted : undefined}>{item.label}{item.href === "/rewards" && <small className={pilot.note}> {NOT_IN_PILOT}</small>}</Link>)}{email ? <><Link prefetch={false} onClick={() => setMenu(false)} href="/profile" aria-current={isCurrent("/profile") ? "page" : undefined}>Profile</Link><button className="mobile-menu-action" onClick={() => { setMenu(false); void signOut(); }}>Sign out</button></> : <Link prefetch={false} onClick={() => setMenu(false)} href="/auth/sign-in" aria-current={isCurrent("/auth/sign-in") ? "page" : undefined}>Sign in</Link>}<Link prefetch={false} onClick={() => setMenu(false)} href="/join" aria-current={isCurrent("/join") ? "page" : undefined}>Join the network</Link></nav>}
  </div>;
}
