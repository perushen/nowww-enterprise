import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/";

  if (code) {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user) {
        const email = data.user.email ?? `user+${data.user.id}@nowww.local`;
        const name =
          (data.user.user_metadata?.full_name as string | undefined) ||
          (data.user.user_metadata?.name as string | undefined) ||
          email.split("@")[0];
        const phone =
          data.user.phone ||
          `+27${data.user.id.replace(/\D/g, "").slice(0, 9).padEnd(9, "0")}`;

        await prisma.user.upsert({
          where: { email },
          update: { name, supabaseId: data.user.id },
          create: {
            email,
            phone,
            name,
            supabaseId: data.user.id,
            role: "USER",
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
