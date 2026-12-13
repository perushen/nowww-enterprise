import type { Viewport } from "next";
import { Suspense } from "react";
import { AgentOrder } from "@/components/agent/agent-order";
export const viewport: Viewport = { interactiveWidget: "resizes-content" };
export const metadata = { title: "Ask Noah", description: "Work through your everyday plans with Noah, your personal NOWWW assistant." };
export default function AgentPage() { return <Suspense fallback={<div className="loading-page">Opening Noah…</div>}><AgentOrder /></Suspense>; }
