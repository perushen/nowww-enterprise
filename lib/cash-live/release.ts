// Deliberate code-level stop: approval and an environment variable alone
// cannot open intake while merchant acceptance, dispatch, and remedy are unproven.
export const CASH_INTAKE_WIRED: boolean = false;

export function cashIntakeAllowed(env: Record<string, string | undefined>, flowProven: boolean) {
  return flowProven && env.NODE_ENV === "production" && env.VERCEL_ENV === "production" &&
    env.ENTERPRISE_DEMO !== "true" && env.NOWWW_LIVE_COD_ENABLED === "true";
}

/** Independent recovery-only lane; turning off intake must not hide open custody. */
export function cashRecoveryAllowed(env: Record<string,string|undefined>, releaseReady: boolean) {
  return releaseReady && env.NODE_ENV === "production" && env.VERCEL_ENV === "production" &&
    env.ENTERPRISE_DEMO !== "true" && env.NOWWW_LIVE_COD_RECOVERY_ENABLED === "true";
}

export function cashRecoveryOutlets(env:Record<string,string|undefined>) {
  const list=(env.NOWWW_LIVE_COD_RECOVERY_OUTLETS??"").split(",").map(i=>i.trim()).filter(Boolean);
  return list.length>0&&list.length<=20&&list.every(i=>/^[A-Za-z0-9_-]{3,96}$/.test(i))?list:[];
}
