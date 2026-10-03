import { ThemeSelector } from "@/components/theme/theme-provider";
import { AdminSidebar } from "@/components/admin/sidebar";
import { NotificationBell } from "@/components/site/notification-bell";
import { LiveToasts } from "@/components/site/live-toasts";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-bg text-foreground">
      <AdminSidebar />

      <div className="flex min-h-screen flex-1 flex-col min-w-0 md:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-foreground/10 bg-background/80 px-4 md:px-8 backdrop-blur">
          <p className="min-w-0 truncate text-sm text-muted">
            Operations console<span className="hidden sm:inline"> ·{" "}
            <span className="text-primary">South Africa</span></span>
          </p>
          <div className="flex shrink-0 items-center gap-3"><ThemeSelector />
            {/* Operator alerts: a store overdue, an order dispatch gave up on, a
                live store moving its pin. Written by notifyOperators with an
                /admin link; until now nothing on the desk could show them. */}
            <NotificationBell compact />
            <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-primary">
              Admin
            </span>
            <div className="hidden h-8 w-8 items-center justify-center rounded-full bg-foreground/10 text-xs font-semibold sm:flex">
              NW
            </div>
          </div>
        </header>
        <main id="main-content" className="flex-1 p-4 md:p-8">{children}</main>
      </div>
      <LiveToasts />
    </div>
  );
}
