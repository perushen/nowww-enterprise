import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSupabase } from "@/lib/env";
import { resolveIdentity } from "@/lib/auth/identity";

/** Comma-separated admin emails, e.g. admin@nowww.app,ops@nowww.app */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "admin@nowww.app")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isPublicAdminAllowed() {
  // Hard lock always wins
  if (process.env.ADMIN_REQUIRE_AUTH === "true") return false;

  // Production enterprise: admin is NEVER public unless ENTERPRISE_DEMO=true
  // (ADMIN_ALLOW_PUBLIC alone is ignored in production — too easy to leave open)
  if (process.env.VERCEL_ENV === "production") {
    return process.env.ENTERPRISE_DEMO === "true";
  }

  // Local / preview without Supabase: open demo console
  if (!hasSupabase()) return true;
  return process.env.ADMIN_ALLOW_PUBLIC === "true";
}

export async function getAdminSession(req?: Request): Promise<{
  ok: boolean;
  email?: string;
  reason?: string;
}> {
  if (isPublicAdminAllowed()) {
    return { ok: true, reason: "public_admin" };
  }

  // Demo header identity with ADMIN role (local / smoke)
  if (req) {
    const identity = await resolveIdentity(req);
    if (identity?.role === "ADMIN") {
      return { ok: true, email: identity.email, reason: "identity_admin" };
    }
  }

  if (!hasSupabase()) {
    return { ok: false, reason: "supabase_required" };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      return { ok: false, reason: "unauthenticated" };
    }

    const email = user.email.toLowerCase();
    const allowed = adminEmails();
    if (allowed.length && !allowed.includes(email)) {
      return { ok: false, reason: "not_admin", email };
    }

    return { ok: true, email };
  } catch {
    return { ok: false, reason: "auth_error" };
  }
}

/** API guard — returns a 401/403 NextResponse when not admin, else null */
export async function requireAdminApi(req: Request) {
  const session = await getAdminSession(req);
  if (session.ok) return null;
  const status =
    session.reason === "not_admin" || session.reason === "forbidden"
      ? 403
      : 401;
  return NextResponse.json(
    {
      error:
        status === 403
          ? "Admin access required"
          : "Unauthorized — sign in as admin",
      reason: session.reason,
    },
    { status },
  );
}
