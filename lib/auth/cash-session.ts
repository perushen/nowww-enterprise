import type { Prisma } from "@prisma/client";
import { type AppRole, type Identity, resolveIdentity } from "@/lib/auth/identity";
import { rehearsalScope, verifiedRehearsalRole, parseRehearsalSubjects } from "@/lib/auth/rehearsal-session";
import { loopbackCashRequest } from "@/lib/cash-rehearsal";

type Env = Record<string, string | undefined>;
type CashScope = { bookingId: string; subjects: Readonly<Record<AppRole, string>> };
type CashAccess = { actor: Identity; scope: Prisma.BookingWhereInput; bookingId?: string };
type AccessResult = { status: 401 | 403 | 404 } | { status: 200; access: CashAccess };
const protectedProject = "prj_rEfOUeaKBElvNpqY6XGZOA2X3t0z";
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);
const noExternalCredentials = /^(?:PAYSTACK_SECRET_KEY|STRIPE_SECRET_KEY|WHATSAPP_ACCESS_TOKEN|VAPID_PRIVATE_KEY|TWILIO_AUTH_TOKEN|CRON_SECRET)$/;

/** Exact environment, one order, four distinct subjects, verified browser
 * cookies only. This never authorizes a live order or a different preview. */
export function authenticatedCashScope(req: Request, env: Env = process.env): CashScope | null {
  const bookingId = env.NOWWW_STAGING_CASH_BOOKING_ID ?? "";
  if (!/^noah_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(bookingId) ||
      req.headers.has("authorization") || req.headers.has("x-nowww-user-id") || req.headers.has("x-nowww-email") ||
      req.headers.get("sec-fetch-site") === "cross-site") return null;
  const url = new URL(req.url);
  const validMethod = (origin: string) => req.method === "GET" || (req.method === "POST" &&
    req.headers.get("origin") === origin && req.headers.get("content-type")?.split(";")[0].trim() === "application/json");
  if (env.NOWWW_STAGING_SYNTHETIC_CASH === "true" && env.VERCEL_PROJECT_ID === protectedProject && validMethod(url.origin)) {
    const subjects = rehearsalScope(req,env);
    return subjects ? {bookingId,subjects} : null;
  }
  // Same signed-cookie path against a strictly loopback-only, disposable setup
  // for local integration tests. The older demo-header shortcut stays separate.
  if (env.NOWWW_AUTHENTICATED_LOCAL_REHEARSAL !== "true" ||
      !["development", "test"].includes(env.NODE_ENV ?? "") ||
      Boolean(env.VERCEL || env.VERCEL_ENV || env.VERCEL_PROJECT_ID) ||
      env.ADMIN_REQUIRE_AUTH !== "true" || env.ENTERPRISE_DEMO === "true" ||
      env.NOWWW_LIVE_TRANSPORT === "true" || env.NOWWW_ALLOW_EXTERNAL_AI === "true" ||
      Object.keys(env).some(key => noExternalCredentials.test(key) && Boolean(env[key]?.trim())) ||
      !loopback.has(url.hostname)) return null;
  try {
    const auth = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    const db = new URL(env.DATABASE_URL ?? "");
    const app = new URL(env.NEXT_PUBLIC_APP_URL ?? "");
    if (app.protocol !== "http:" || !loopback.has(app.hostname) || app.host !== req.headers.get("host") || !validMethod(app.origin) ||
        auth.protocol !== "http:" || !["postgres:","postgresql:"].includes(db.protocol) || db.search ||
        !loopback.has(auth.hostname) || !loopback.has(db.hostname) ||
        !db.pathname.startsWith("/nowww_") || !db.pathname.endsWith("_disposable")) return null;
  } catch { return null; }
  const subjects = parseRehearsalSubjects(env);
  return subjects ? {bookingId,subjects} : null;
}

export function cashBookingScope(scope: CashScope): Prisma.BookingWhereInput {
  return {
    id:scope.bookingId,
    user:{is:{supabaseId:scope.subjects.USER}},
    vendor:{is:{user:{is:{supabaseId:scope.subjects.VENDOR}}}},
    OR:[
      {driverId:null},
      {driver:{is:{user:{is:{supabaseId:scope.subjects.DRIVER}}}}},
    ],
  };
}

export async function requireCashAccess(req: Request): Promise<AccessResult> {
  if (loopbackCashRequest(req)) {
    const actor = await resolveIdentity(req);
    return actor?.mode === "demo" ? {status:200,access:{actor,scope:{}}} : {status:401};
  }
  const scope = authenticatedCashScope(req);
  if (!scope) return {status:404};
  const actor = await resolveIdentity(req);
  if (!actor) return {status:401};
  if (!verifiedRehearsalRole(actor,scope.subjects)) return {status:403};
  return {status:200,access:{actor,scope:cashBookingScope(scope),bookingId:scope.bookingId}};
}
