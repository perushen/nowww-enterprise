"use client";

import { ThemeSelector } from "@/components/theme/theme-provider";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { disableBrowserPush } from "@/lib/push/browser";
import { apiFetch } from "@/lib/store";
import { useSession } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/site/logo";
import { NotificationBell } from "@/components/site/notification-bell";
import { LiveToasts } from "@/components/site/live-toasts";
import { cn } from "@/lib/utils";

export function PortalShell({
  title,
  accent,
  nav,
  children,
}: {
  title: string;
  accent: string;
  nav: Array<{ href: string; label: string }>;
  children: React.ReactNode;
}) {
  void accent;
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();

  async function signOut() {
    await disableBrowserPush(apiFetch).catch(() => undefined);
    if (isSupabaseConfigured()) await createClient().auth.signOut();
    session.clearSession();
    router.push("/join");
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-foreground">
      <header className="sticky top-0 z-40 border-b border-foreground/10 bg-[var(--bg)]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Logo href="/join" height={28} />
            {/* At phone width there is room for one letter of the title ("M…"), which
                says nothing; the active tab below already names the page. */}
            <span
              className="hidden truncate rounded-full px-2.5 py-0.5 text-xs font-semibold sm:block"
              style={{ background: "var(--intent)", color: "var(--accent)" }}
            >
              {title}
            </span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <ThemeSelector /><NotificationBell compact />
            <span className="hidden max-w-[140px] truncate text-muted sm:inline">
              {session.name || session.email || "Guest"}
            </span>
            <Button size="sm" variant="outline" className="whitespace-nowrap" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 pb-2.5 sm:px-6 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {nav.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm whitespace-nowrap transition",
                  active
                    ? "bg-primary/15 font-medium text-primary"
                    : "text-muted hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main id="main-content" className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
      <LiveToasts />
    </div>
  );
}
