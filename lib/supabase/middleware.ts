import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function adminEmails() {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function requireAdminAuth() {
  return process.env.ADMIN_REQUIRE_AUTH === "true" || !isLocalDemoAllowed() ||
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const requestedPath = request.nextUrl.pathname;
  const protectsAdmin = requestedPath.startsWith("/admin") &&
    requestedPath !== "/admin/tech-brief" && !requestedPath.startsWith("/admin/tech-brief/");
  if ((!url || !key) && protectsAdmin && requireAdminAuth()) {
    return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 });
  }

  // Public routes remain available if auth configuration is missing.
  if (!url || !key) {
    return supabaseResponse;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  // Public tech brief redirect under /admin/tech-brief must not be blocked
  if (path === "/admin/tech-brief" || path.startsWith("/admin/tech-brief/")) {
    return supabaseResponse;
  }
  // Admin console + sensitive bulk APIs (not vendor self-service /api/vendors/me)
  const isAdminRoute =
    path.startsWith("/admin") ||
    path === "/api/stats" ||
    path === "/api/users" ||
    path === "/api/vendors";

  if (isAdminRoute && requireAdminAuth()) {
    if (!user || !user.email_confirmed_at) {
      if (path.startsWith("/api/")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const redirect = request.nextUrl.clone();
      redirect.pathname = "/auth/sign-in";
      redirect.searchParams.set("next", path);
      return NextResponse.redirect(redirect);
    }

    const email = user.email?.toLowerCase() ?? "";
    const allowed = adminEmails();
    if (!email || !allowed.includes(email)) {
      if (path.startsWith("/api/")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const redirect = request.nextUrl.clone();
      redirect.pathname = "/";
      redirect.searchParams.set("error", "admin");
      return NextResponse.redirect(redirect);
    }
  }

  return supabaseResponse;
}
