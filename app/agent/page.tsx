import { Suspense } from "react";
import { AgentOrder } from "@/components/agent/agent-order";
export const metadata = { title: "Ask Noah", description: "Work through your everyday plans with Noah, your personal NOWWW assistant." };
export default function AgentPage() {
  const referencePhotoEnabled = process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_PROJECT_ID === "prj_rEfOUeaKBElvNpqY6XGZOA2X3t0z" &&
    process.env.NOWWW_REFERENCE_PHOTO_PREVIEW === "true";
  return <Suspense fallback={<div className="loading-page">Opening Noah…</div>}><AgentOrder referencePhotoEnabled={referencePhotoEnabled} /></Suspense>; }
