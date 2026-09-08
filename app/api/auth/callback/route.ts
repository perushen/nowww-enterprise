import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { adminEmails } from "@/lib/auth/admin";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const nextRaw = searchParams.get("next") ?? "/";
  const next = nextRaw.startsWith("/") ? nextRaw : "/";

  if (code) {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user?.email && data.user.email_confirmed_at) {
        const email = (
          data.user.email ?? `user+${data.user.id}@nowww.local`
        ).toLowerCase();
        const name =
          (data.user.user_metadata?.full_name as string | undefined) ||
          (data.user.user_metadata?.name as string | undefined) ||
          email.split("@")[0];
        const phone =
          data.user.phone ||
          `+27${data.user.id.replace(/\D/g, "").slice(0, 9).padEnd(9, "0")}`;

        const isAdmin = adminEmails().includes(email);
        const role = isAdmin ? ("ADMIN" as const) : undefined;

        await prisma.user.upsert({
          where: { email },
          update: {
            name,
            supabaseId: data.user.id,
            ...(role ? { role } : {}),
          },
          create: {
            email,
            phone,
            name,
            supabaseId: data.user.id,
            role: role || "USER",
          },
        });

        return NextResponse.redirect(`${origin}${next}`);
      }
    } catch (e) {
      console.error("[auth/callback]", e);
    }
  }

  return NextResponse.redirect(`${origin}/auth/sign-in?error=auth`);
}
