import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { prisma } from "@/lib/prisma";
import { hasSupabase } from "@/lib/env";
import { looksLikeAccessToken, subjectFromCookies, subjectFromToken } from "@/lib/supabase/verify";

export type AppRole = "USER" | "VENDOR" | "DRIVER" | "ADMIN";

export type Identity = {
  userId: string;
  email: string;
  name: string;
  phone: string;
  role: AppRole;
  /**
   * How this identity was established, for provenance rather than permission.
   * Nothing switches on it today, and that is exactly why a WhatsApp thread
   * must not borrow "demo": the day something does gate on this, a message
   * from a phone would be treated as the local development header path.
   */
  mode: "supabase" | "demo" | "whatsapp";
  /**
   * The auth service's own id for this person, when there is one.
   *
   * Needed because a document's storage path must begin with `auth.uid()` for
   * the bucket policies to match it, and that is this value -- not `userId`,
   * which is our cuid. Using the cuid would produce a folder nobody could read
   * from, its owner included, and the failure would look like a permissions bug
   * rather than the mismatch it is. Null in demo mode, where there is no auth
   * service and therefore no storage either.
   */
  supabaseId: string | null;
};

/** A verified Supabase subject only becomes an actor if we know them locally. */
async function actorForSubject(subjectId: string): Promise<Identity | null> {
  const record = await prisma.user.findFirst({ where: { supabaseId: subjectId } });
  if (!record) return null;
  return {
    userId: record.id,
    email: record.email,
    name: record.name,
    phone: record.phone,
    role: record.role as AppRole,
    mode: "supabase",
    supabaseId: record.supabaseId,
  };
}

/**
 * Identity from an `Authorization: Bearer <access token>` header.
 *
 * A native app holds an access token, not cookies, so without this no Expo
 * build can authenticate at all. The token is verified with the auth service on
 * every request rather than decoded locally — an expired or revoked session
 * must stop working immediately, and a self-signed JWT must never be believed.
 *
 * Being a header rather than an ambient cookie, this path also carries no CSRF
 * exposure: a hostile page cannot make a browser attach it.
 */
async function identityFromBearer(req: Request): Promise<Identity | null> {
  const header = req.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  // A plausible JWT, not an arbitrary blob to hand to the auth service.
  if (!looksLikeAccessToken(token)) return null;

  try {
    const subject = await subjectFromToken(token);
    // Same bar as the cookie path: a confirmed email and a known local account.
    if (!subject?.email || !subject.emailConfirmed) return null;
    return await actorForSubject(subject.id);
  } catch {
    return null;
  }
}

/**
 * Resolve the current actor from a Supabase session cookie, a bearer token, or
 * demo headers.
 *
 * Demo headers (set by client portals when Supabase is off):
 *   X-Nowww-User-Id | X-Nowww-Email
 */
export async function resolveIdentity(req: Request): Promise<Identity | null> {
  // Native private operations explicitly require bearer authentication.
  // Ambient browser cookies must never override the screen's account, and an
  // invalid bearer must not fall back to a cookie or demo actor.
  const authMode = req.headers.get("x-nowww-auth-mode");
  if (authMode !== null) return authMode === "bearer" && hasSupabase() ? identityFromBearer(req) : null;
  if (hasSupabase()) {
    // 1) Browser session cookie.
    try {
      const subject = await subjectFromCookies();
      if (subject?.email && subject.emailConfirmed) {
        const actor = await actorForSubject(subject.id);
        if (actor) return actor;
      }
    } catch {
      return null; // Authentication failures must never become demo sessions.
    }

    // 2) Native clients, which have a token instead of cookies.
    return await identityFromBearer(req);
  }

  if (!isLocalDemoAllowed()) return null;

  // 2) Explicit local demo identity headers
  const userId = req.headers.get("x-nowww-user-id")?.trim();
  const email = req.headers.get("x-nowww-email")?.trim().toLowerCase();

  if (userId) {
    const record = await prisma.user.findUnique({ where: { id: userId } });
    if (record) {
      return {
        userId: record.id,
        email: record.email,
        name: record.name,
        phone: record.phone,
        role: record.role as AppRole,
        mode: "demo",
        supabaseId: record.supabaseId,
      };
    }
  }

  if (email) {
    const record = await prisma.user.findUnique({ where: { email } });
    if (record) {
      return {
        userId: record.id,
        email: record.email,
        name: record.name,
        phone: record.phone,
        role: record.role as AppRole,
        mode: "demo",
        supabaseId: record.supabaseId,
      };
    }
  }

  return null;
}

export function requireRole(identity: Identity, roles: AppRole[]) {
  if (!roles.includes(identity.role) && identity.role !== "ADMIN") {
    return false;
  }
  return true;
}

