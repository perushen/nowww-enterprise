"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  Store,
  Users,
  Settings,
  Flag,
  ArrowLeft,
  FileText,
  ShieldCheck,
  Receipt,
  ScrollText,
  Activity,
  LifeBuoy,
  BarChart3,
  Gift,
  MessagesSquare,
  Banknote,
  Siren,} from "lucide-react";
import { Logo } from "@/components/site/logo";

const nav = [
  { href: "/admin", label: "Control tower", icon: LayoutDashboard, exact: true },
  { href: "/admin/operations", label: "Live ops", icon: Activity },
  { href: "/admin/transport-recovery", label: "Confirmation reviews", icon: LifeBuoy },
  { href: "/admin/service-intake", label: "Service intake", icon: ShieldCheck },
  { href: "/admin/orders", label: "Orders", icon: Package },
  { href: "/admin/approvals", label: "Approvals", icon: ShieldCheck },
  { href: "/admin/payments", label: "Payments", icon: Receipt },
  { href: "/admin/payouts", label: "Payouts", icon: Banknote },
  { href: "/admin/support", label: "Support", icon: LifeBuoy },
  { href: "/admin/control-room", label: "Control Room", icon: Siren },
  { href: "/admin/chat", label: "Conversations", icon: MessagesSquare },
  { href: "/admin/rewards", label: "Rewards", icon: Gift },
  { href: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/admin/audit", label: "Audit", icon: ScrollText },
  { href: "/admin/vendors", label: "Merchants", icon: Store },
  { href: "/admin/merchant-operations", label: "Store availability", icon: Store },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/milestones", label: "Milestones", icon: Flag },
  /** TEMP: public brief (no admin lock) - remove when archived */
  {
    href: "/tech-brief",
    label: "Tech brief",
    icon: FileText,
    temp: true,
  },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

export function AdminSidebar() {
  const pathname = usePathname();

  return (
    <aside className="relative md:fixed inset-y-0 left-0 z-40 flex w-full md:w-64 flex-col border-r border-foreground/10 bg-[var(--card)]/95 backdrop-blur-xl">
      <div className="flex flex-col gap-1 border-b border-foreground/10 px-5 py-5">
        <Logo href="/admin" height={32} />
        <p className="pl-0.5 text-xs font-medium text-primary">Enterprise</p>
      </div>

      <nav className="flex flex-1 flex-row md:flex-col overflow-x-auto gap-0.5 p-3">
        {nav.map(({ href, label, icon: Icon, exact, temp }) => {
          const active = exact
            ? pathname === href
            : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={[
                "flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition",
                active
                  ? "bg-primary/15 font-medium text-primary"
                  : "text-muted hover:bg-foreground/5 hover:text-foreground",
              ].join(" ")}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{label}</span>
              {temp ? (
                <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-warning">
                  Temp
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-foreground/10 p-3">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-muted transition hover:bg-foreground/5 hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to site
        </Link>
      </div>
    </aside>
  );
}
