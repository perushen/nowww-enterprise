"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./logo";
import { useSession } from "@/lib/store";
import {
  createClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const links = [
  { href: "/ride", label: "Rides" },
  { href: "/feed", label: "Food" },
  { href: "/order", label: "Get" },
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
    const onScroll = () => setScrolled(window.scrollY > 8);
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
    <header
      className={cn(
        "sticky top-0 z-50 border-b transition duration-300",
        scrolled
          ? "border-white/10 bg-[#070708]/92 shadow-[0_8px_40px_-20px_rgb(0_0_0/0.9)] backdrop-blur-xl"
          : "border-transparent bg-[#070708]/50 backdrop-blur-md",
      )}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo height={34} />
        <nav className="hidden items-center gap-0.5 md:flex">
          {links.map((l) => {
            const active =
              pathname === l.href || pathname.startsWith(`${l.href}/`);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-sm transition",
                  active
                    ? "bg-primary/15 font-medium text-primary"
                    : "text-zinc-400 hover:bg-white/5 hover:text-white",
                )}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(new Event("nowww:open-cmdk"))
            }
            className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-zinc-500 transition hover:border-white/20 hover:text-zinc-300 lg:inline-flex"
            title="Open command palette"
          >
            <span>Search</span>
            <kbd className="rounded border border-white/10 bg-black/40 px-1 font-mono text-[10px]">
              ⌘K
            </kbd>
          </button>
          <Link
            href="/order"
            className="btn-shimmer hidden rounded-full bg-primary px-5 py-2 text-sm font-semibold text-black shadow-[0_0_24px_-8px_rgb(0_255_159/0.55)] transition hover:bg-[#33ffb2] sm:inline-flex"
          >
            Order now
          </Link>
          {email || session.userId ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="max-w-[140px] truncate rounded-full border border-white/12 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/5"
              title={email || session.email}
            >
              Sign out
            </button>
          ) : (
            <Link
              href="/join"
              className="rounded-full border border-white/12 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/5"
            >
              Join
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
