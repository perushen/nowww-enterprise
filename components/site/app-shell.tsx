import { Navbar } from "./navbar";
import { BottomNav } from "./bottom-nav";
import { CommandPalette } from "@/components/wow/command-palette";
import { LiveToasts } from "@/components/site/live-toasts";

export function AppShell({
  children,
  showNav = true,
}: {
  children: React.ReactNode;
  showNav?: boolean;
}) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-bg text-foreground">
      {showNav && <Navbar />}
      <div className="flex-1 pb-24 md:pb-0">{children}</div>
      {showNav && <BottomNav />}
      <CommandPalette />
      <LiveToasts />
    </div>
  );
}
