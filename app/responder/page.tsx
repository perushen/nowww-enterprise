import type { Metadata } from "next";
import { AppShell } from "@/components/site/app-shell";
import { ResponderDashboard } from "@/components/control-room/responder-dashboard";

export const metadata: Metadata = { title: "Responder · NOWWW Control Room" };

export default function ResponderPage() {
  return <AppShell><main id="main-content" className="container-app pb-20"><ResponderDashboard /></main></AppShell>;
}
