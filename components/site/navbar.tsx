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

const links = [
  { href: "/feed", label: "Feed" },
  { href: "/ride", label: "Ride" },
  { href: "/offers", label: "Offers" },
  { href: "/orders", label: "Orders" },
  { href: "/join", label: "Portals" },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  const [email, setEmail] = useState<string | null>(null);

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

  async function signOut() {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    session.setProfile({ name: "", email: "", phone: "" });
    setEmail(null);
    router.push("/");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/5 bg-bg/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-1 md:flex">
          {links.map((l) => {
            const active =
              pathname === l.href || pathname.startsWith(`${l.href}/`);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={[
                  "rounded-full px-3.5 py-1.5 text-sm transition",
                  active
                    ? "bg-primary/15 font-medium text-primary"
                    : "text-gray-300 hover:bg-white/5 hover:text-white",
                ].join(" ")}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/order"
            className="hidden rounded-full bg-primary px-4 py-2 text-sm font-semibold text-black transition hover:bg-primary/90 sm:inline-flex"
          >
            Order
          </Link>
          {email ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="max-w-[140px] truncate rounded-full border border-white/15 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/5"
              title={email}
            >
              Sign out
            </button>
          ) : (
            <Link
              href="/auth/sign-in"
              className="rounded-full border border-white/15 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/5"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
