"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "@/lib/store";
import { Button } from "@/components/ui/button";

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
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();

  function signOut() {
    session.clearSession();
    router.push("/join");
  }

  return (
    <div className="min-h-[100dvh] bg-bg text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3">
            <Link href="/join" className="flex items-center gap-2">
              <Image
                src="/nowww-icon.png"
                alt="nowww"
                width={28}
                height={28}
                className="rounded-lg"
              />
              <span className="font-bold tracking-tighter">nowww</span>
            </Link>
            <span
              className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
              style={{ background: `${accent}22`, color: accent }}
            >
              {title}
            </span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="hidden text-gray-400 sm:inline">
              {session.name || session.email || "Guest"}
            </span>
            <Button size="sm" variant="outline" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 pb-2">
          {nav.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={[
                  "rounded-full px-3 py-1.5 text-sm whitespace-nowrap transition",
                  active
                    ? "bg-primary/15 font-medium text-primary"
                    : "text-gray-400 hover:text-white",
                ].join(" ")}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
