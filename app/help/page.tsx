import type { Metadata } from "next";
import { AppShell } from "@/components/site/app-shell";
import { HelpRequest } from "@/components/control-room/help-request";

export const metadata: Metadata = { title: "I need help · NOWWW Control Room" };

export default function HelpPage() {
  return <AppShell><main id="main-content" className="container-app pb-20"><HelpRequest /></main></AppShell>;
}
