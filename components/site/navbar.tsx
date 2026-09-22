"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowUpRight, Menu, X, Search } from "lucide-react";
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
  /**
   * Sign in and come back to where you were. These two links sent everyone to
   * the default destination instead, so a person reading a conversation or
   * looking at their rewards signed in and lost the page they were on -- which
   * reads as the site having forgotten what they were doing.
   *
   * /auth/sign-in itself is excluded, because returning there would loop.
   */
  const signInHref = pathname && !pathname.startsWith("/auth/")
    ? `/auth/sign-in?next=${encodeURIComponent(pathname)}`
    : "/auth/sign-in";
  const router = useRouter();
  const clearSession = useSession((s) => s.clearSession);
  const [email, setEmail] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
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
  return <div className="nav-float-wrap">
    <header className="navigation glass-nav">
      <Logo height={34} />
      <nav aria-label="Main navigation" className="desktop-links">{links.map((item) => <Link prefetch={false} key={item.href} href={item.href} aria-current={pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/")) ? "page" : undefined}>{item.label}</Link>)}</nav>
      <div className="nav-actions">
        <button className="icon-button nav-search" aria-label="Search platform" onClick={() => window.dispatchEvent(new Event("nowww:open-cmdk"))}><Search size={18} /></button>
        <ThemeSelector />
        {email && <Link className="nav-signin" href="/profile">Profile</Link>}
        {email && <NotificationBell compact />}
        {email ? <button className="nav-signin" onClick={() => void signOut()}>Sign out</button> : <Link prefetch={false} className="nav-signin" href={signInHref}>Sign in <ArrowUpRight size={15} /></Link>}
        <button className="icon-button menu-toggle" aria-expanded={menu} aria-controls="mobile-menu" aria-label={menu ? "Close navigation" : "Open navigation"} onClick={() => setMenu(!menu)}>{menu ? <X size={20} /> : <Menu size={20} />}</button>
      </div>
    </header>
    {menu && <nav id="mobile-menu" aria-label="Mobile navigation" className="mobile-menu glass-nav">{links.map((item) => <Link prefetch={false} onClick={() => setMenu(false)} href={item.href} key={item.href}>{item.label}</Link>)}<Link prefetch={false} href={signInHref}>Sign in</Link><Link prefetch={false} href="/join">Join the network</Link></nav>}
  </div>;
}
