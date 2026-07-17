"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./logo";
import { NotificationBell } from "./notification-bell";
import { useSession } from "@/lib/store";
import {
  createClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const links = [
  { href: "/ride", label: "Rides" },
  { href: "/feed", label: "Food" },
  { href: "/category/liquor", label: "Liquor" },
  { href: "/category/cannabis", label: "Cannabis" },
  { href: "/category/fashion", label: "Fashion" },
  { href: "/category/beauty", label: "Beauty" },
  { href: "/offers", label: "Offers" },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  const [email, setEmail] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setEmail(session.email || null);
      return;
    }
    const supabase = createClient();
    void supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? session.email ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setEmail(s?.user?.email ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, [session.email]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function signOut() {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    session.clearSession();
    setEmail(null);
    router.push("/");
    router.refresh();
  }

  return (
    <div className="nav-float-wrap">
      <header
        className={cn(
          "glass-nav mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 rounded-full px-3 transition duration-300 sm:h-[3.75rem] sm:px-4",
          scrolled && "shadow-[0_20px_50px_-24px_rgb(0_0_0/0.95)]",
        )}
      >
        <Logo height={30} className="pl-1" />

        <nav className="hidden items-center gap-0.5 lg:flex">
          {links.map((l) => {
            const base = l.href.split("?")[0];
            const active =
              l.href === "/ride"
                ? pathname.startsWith("/ride")
                : l.href === "/feed"
                  ? pathname.startsWith("/feed")
                  : l.href === "/offers"
                    ? pathname.startsWith("/offers")
                    : pathname === base;
            return (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "rounded-full px-2.5 py-1.5 text-[12px] font-medium transition xl:px-3.5 xl:text-[13px]",
                  active
                    ? "bg-primary/15 text-primary"
                    : "text-zinc-400 hover:bg-white/5 hover:text-white",
                )}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("nowww:open-cmdk"))}
            className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] text-zinc-500 transition hover:border-white/20 hover:text-zinc-300 lg:inline-flex"
            title="Open command palette"
          >
            <span>Search</span>
            <kbd className="rounded-md border border-white/10 bg-white/5 px-1 font-mono text-[10px] text-zinc-400">
              ⌘K
            </kbd>
          </button>
          <NotificationBell />
          <Link
            href="/order"
            className="btn-shimmer hidden rounded-full bg-primary px-4 py-2 text-[13px] font-semibold text-black shadow-[0_0_24px_-8px_rgb(0_255_159/0.5)] transition hover:bg-[#33ffb2] sm:inline-flex"
          >
            Order now
          </Link>
          {email || session.userId ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="max-w-[120px] truncate rounded-full border border-white/10 px-3.5 py-2 text-[13px] font-medium text-white transition hover:bg-white/5"
              title={email || session.email}
            >
              Sign out
            </button>
          ) : (
            <Link
              href="/join"
              className="rounded-full border border-white/10 px-3.5 py-2 text-[13px] font-medium text-white transition hover:bg-white/5"
            >
              Join
            </Link>
          )}
        </div>
      </header>
    </div>
  );
}
