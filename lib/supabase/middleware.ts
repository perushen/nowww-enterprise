import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function adminEmails() {
  return (process.env.ADMIN_EMAILS || "admin@nowww.app")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function requireAdminAuth() {
  if (process.env.ADMIN_REQUIRE_AUTH === "true") return true;
  // Sales/demo escape hatch only
  if (process.env.ENTERPRISE_DEMO === "true") return false;
  // Production always protects admin routes
  if (process.env.VERCEL_ENV === "production") return true;
  if (process.env.ADMIN_ALLOW_PUBLIC === "true") return false;
  // If Supabase configured, protect admin by default
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // No Supabase → pass through (demo mode)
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
    if (!user) {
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
    if (allowed.length && email && !allowed.includes(email)) {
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
