import { pilotConfig } from "@/lib/pilot-config";
type PilotConfig = ReturnType<typeof pilotConfig>;
import { haversineKm } from "@/lib/ride/geo";
import type { DriverDocumentExpirySummary } from "@/lib/document-expiry-contract";
 type DriverPosition = {currentLat:number|null;currentLng:number|null;locationUpdatedAt:Date|null;locationAccuracy:number|null};
export function freshLocation(d:DriverPosition,now=Date.now(),config=pilotConfig()) {
 const age=d.locationUpdatedAt?now-d.locationUpdatedAt.getTime():Infinity;
 return typeof d.currentLat==="number"&&Number.isFinite(d.currentLat)&&Math.abs(d.currentLat)<=90&&typeof d.currentLng==="number"&&Number.isFinite(d.currentLng)&&Math.abs(d.currentLng)<=180&&age>=0&&age<config.locationFreshnessSeconds*1000&&typeof d.locationAccuracy==="number"&&Number.isFinite(d.locationAccuracy)&&d.locationAccuracy>=0&&d.locationAccuracy<=config.locationAccuracyMetres;
}
export function nearPickup(d:DriverPosition,p:{lat:number;lng:number},radius=pilotConfig().dispatchRadiusKm,config=pilotConfig()){return freshLocation(d,Date.now(),config)&&haversineKm(p,{lat:d.currentLat!,lng:d.currentLng!})<=radius;}

export type DispatchVisibility = {
  /** Whether a job offered right now could reach this driver at all. */
  visible: boolean;
  reason: "visible" | "not_approved" | "documents_ineligible" | "offline" | "on_job" | "no_location" | "stale_location" | "imprecise_location";
  /** Seconds since the device last reported, or null if it never has. */
  locationAgeSeconds: number | null;
  /** How old a position may be before dispatch stops seeing the driver. */
  freshnessSeconds: number;
  /** What to tell the driver, in one sentence, with what to do about it. */
  message: string;
};

function spoken(seconds: number) {
  if (seconds < 90) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.round(seconds / 60);
  return minutes < 90 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

/**
 * Written once, here, so the web page and the app say the same thing. Each
 * "not receiving offers" names the cause and the one thing that fixes it.
 */
function visibilityMessage(reason: DispatchVisibility["reason"], age: number | null, config: PilotConfig) {
  switch (reason) {
    case "visible": return `Visible to dispatch. Your location reached NOWWW ${spoken(age ?? 0)} ago.`;
    case "stale_location": return `Not receiving offers: NOWWW last had your location ${spoken(age ?? 0)} ago. Keep NOWWW open with location on.`;
    case "no_location": return "Not receiving offers: NOWWW does not have your location yet. Turn location on and keep NOWWW open.";
    case "imprecise_location": return `Not receiving offers: your location is not precise enough (over ${config.locationAccuracyMetres} m). Turn on precise location, or move to where your phone can see the sky.`;
    case "on_job": return "On a job. New offers start again when it is finished.";
    case "offline": return "You are offline. Go online to receive offers.";
    case "not_approved": return "Offers start once NOWWW approves your account.";
    case "documents_ineligible": return "Not receiving offers: required driving document expiry dates need review.";
  }
}

/**
 * Whether dispatch can see a driver, and if not, why.
 *
 * Dispatch only offers a job to an approved, online, idle driver whose
 * position is recent and precise enough -- `freshLocation` above, the same
 * test `lib/dispatch-offers.ts` applies. A driver whose app stopped reporting
 * stays "Online" in their own eyes and silently drops out of every offer; to
 * them it looks as though the platform is ignoring them. This says so, from
 * the same rule, so the driver's screen and dispatch cannot disagree.
 *
 * Deliberately not about distance: whether a driver is near a pickup depends on
 * the job, and says nothing about whether their app is doing its part.
 */
export function dispatchVisibility(
  d: DriverPosition & { approvalStatus: string; status: string; activeJobs: number; documentExpiry?: Pick<DriverDocumentExpirySummary, "canReceiveNewJobs" | "reason"> },
  now = Date.now(),
  config = pilotConfig(),
): DispatchVisibility {
  const age = d.locationUpdatedAt ? Math.max(0, Math.floor((now - d.locationUpdatedAt.getTime()) / 1000)) : null;
  const base = { locationAgeSeconds: age, freshnessSeconds: config.locationFreshnessSeconds };
  const reason: DispatchVisibility["reason"] =
    d.approvalStatus !== "APPROVED" ? "not_approved"
      : d.status === "BUSY" || d.activeJobs > 0 ? "on_job"
        : d.documentExpiry && !d.documentExpiry.canReceiveNewJobs ? "documents_ineligible"
          : d.status === "OFFLINE" ? "offline"
          : age === null || d.currentLat === null || d.currentLng === null ? "no_location"
            : age >= config.locationFreshnessSeconds ? "stale_location"
              : !freshLocation(d, now, config) ? "imprecise_location"
                : "visible";
  return { visible: reason === "visible", reason, ...base, message: reason === "documents_ineligible" ? `Not receiving offers: ${d.documentExpiry!.reason}` : visibilityMessage(reason, age, config) };
}
