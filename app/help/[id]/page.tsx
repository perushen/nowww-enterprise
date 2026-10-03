import type { Metadata } from "next";
import { AppShell } from "@/components/site/app-shell";
import { HelpStatus } from "@/components/control-room/help-status";

export const metadata: Metadata = { title: "Your request · NOWWW Control Room" };

export default async function HelpCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AppShell><main id="main-content" className="container-app pb-20"><HelpStatus id={id} /></main></AppShell>;
}
