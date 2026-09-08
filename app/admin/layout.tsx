import { ThemeSelector } from "@/components/theme/theme-provider";
import { AdminSidebar } from "@/components/admin/sidebar";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-bg text-foreground">
      <AdminSidebar />

      <div className="flex min-h-screen flex-1 flex-col min-w-0 md:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-foreground/10 bg-background/80 px-4 md:px-8 backdrop-blur">
          <p className="text-sm text-muted">
            Operations console ·{" "}
            <span className="text-primary">South Africa</span>
          </p>
          <div className="flex items-center gap-3"><ThemeSelector />
            <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-primary">
              Admin
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground/10 text-xs font-semibold">
              NW
            </div>
          </div>
        </header>
        <main id="main-content" className="flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
