import "./iris-web.css";
import { Navbar } from "./navbar";
import { BottomNav } from "./bottom-nav";
import { CommandPalette } from "@/components/wow/command-palette";
import { LiveToasts } from "@/components/site/live-toasts";

export function AppShell({
  children,
  showNav = true,
  fitViewport = false,
  iris = false,
}: {
  children: React.ReactNode;
  showNav?: boolean;
  fitViewport?: boolean;
  iris?: boolean;
}) {
  return (
    <div className={"flex min-h-[100dvh] flex-col bg-bg text-foreground" + (fitViewport ? " app-shell-fit" : "") + (iris ? " iris-web" : "")}>
      {showNav && <Navbar />}
      <div className={fitViewport ? "app-shell-fit-content" : "flex-1 pb-24 md:pb-0"}>{children}</div>
      {showNav && <BottomNav iris={iris} />}
      <CommandPalette />
      <LiveToasts />
    </div>
  );
}
