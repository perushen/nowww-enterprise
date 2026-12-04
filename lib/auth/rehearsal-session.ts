import type { AppRole, Identity } from "@/lib/auth/identity";
import { preflight } from "@/scripts/staging-preflight.mjs";

const roles: AppRole[] = ["USER", "VENDOR", "DRIVER", "ADMIN"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Env = Record<string, string | undefined>;

/** This verifier reveals only the calling synthetic account's own role.
 * It is deliberately not a capability to perform a rehearsal action. */
export function rehearsalScope(req: Request, env: Env): Readonly<Record<AppRole, string>> | null {
  if (env.NOWWW_STAGING_SESSION_PROBE !== "true" ||
      !preflight(env, env.NOWWW_STAGING_EXPECTED_SHA, {requireProbe:false}).every(c => c.ok) ||
      !/^prj_[A-Za-z0-9]+$/.test(env.NOWWW_STAGING_EXPECTED_PROJECT_ID ?? "") ||
      env.NOWWW_STAGING_EXPECTED_PROJECT_ID !== env.VERCEL_PROJECT_ID ||
      req.headers.get("host") !== env.VERCEL_URL ||
      new URL(req.url).origin !== `https://${env.VERCEL_URL}` ||
      req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.has("authorization") ||
      req.headers.has("x-nowww-user-id") || req.headers.has("x-nowww-email")) return null;
  return parseRehearsalSubjects(env);
}
export function parseRehearsalSubjects(env: Env): Readonly<Record<AppRole, string>> | null {
  const ids = roles.map(role => env[`NOWWW_STAGING_SUBJECT_${role}`] ?? "");
  if (new Set(ids).size !== roles.length || !ids.every(id => uuid.test(id))) return null;
  return {USER:ids[0], VENDOR:ids[1], DRIVER:ids[2], ADMIN:ids[3]};
}
export function verifiedRehearsalRole(actor: Identity | null, scope: Readonly<Record<AppRole, string>>): AppRole | null {
  return actor?.mode === "supabase" && actor.supabaseId && roles.includes(actor.role) &&
    scope[actor.role] === actor.supabaseId ? actor.role : null;
}
