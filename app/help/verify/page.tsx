import type { Metadata } from "next";
import { AppShell } from "@/components/site/app-shell";
import { HelpVerify } from "@/components/control-room/help-verify";

export const metadata: Metadata = { title: "Get ready · NOWWW Control Room" };

export default function HelpVerifyPage() {
  return <AppShell><main id="main-content" className="container-app pb-20"><HelpVerify /></main></AppShell>;
}
