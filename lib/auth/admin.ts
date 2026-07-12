import { createClient } from "@/lib/supabase/server";
import { hasSupabase } from "@/lib/env";

/** Comma-separated admin emails, e.g. admin@nowww.app,ops@nowww.app */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "admin@nowww.app")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isPublicAdminAllowed() {
  // Local / demo: open admin unless explicitly locked
  if (process.env.ADMIN_REQUIRE_AUTH === "true") return false;
  if (!hasSupabase()) return true;
  return process.env.ADMIN_ALLOW_PUBLIC === "true";
}

export async function getAdminSession(): Promise<{
  ok: boolean;
  email?: string;
  reason?: string;
}> {
  if (isPublicAdminAllowed()) {
    return { ok: true, reason: "public_admin" };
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
