import { notFound } from "next/navigation";
import { localFreshStop } from "@/lib/freshstop-pilot";
import Review from "./review";

export const dynamic = "force-dynamic";

export default function FreshStopPilot() {
  if (!localFreshStop()) notFound();
  return <Review />;
}
