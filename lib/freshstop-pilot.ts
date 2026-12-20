import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";

// No hosted activation path. The rehearsal runs against a fresh loopback database.
export function localFreshStop() {
  return isLocalDemoAllowed() && process.env.FRESHSTOP_FIXTURE === "true" &&
    /^postgresql:\/\/pilot@127\.0\.0\.1:\d+\/nowww_freshstop_\d+$/.test(process.env.DATABASE_URL ?? "");
}
export const fixturePackId = "fixture-freshstop-pack";
