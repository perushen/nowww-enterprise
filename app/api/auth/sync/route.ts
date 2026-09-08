import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { hasSupabase } from "@/lib/env";
import { adminEmails } from "@/lib/auth/admin";

export async function POST(req: Request) {
  let body: { name?: string; email?: string; phone?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty */
  }

  if (!hasSupabase()) {
    return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 });
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email || !user.email_confirmed_at) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const email = user.email.toLowerCase();
    const name =
      body.name ||
      (user.user_metadata?.full_name as string | undefined) ||
      email.split("@")[0];
    const phone =
      body.phone ||
      user.phone ||
      `+27${user.id.replace(/\D/g, "").slice(0, 9).padEnd(9, "0")}`;

    // Promote allowlisted ops emails to ADMIN (enterprise console access)
    const isAdminEmail = adminEmails().includes(email);
    const role = isAdminEmail ? ("ADMIN" as const) : undefined;

    const record = await prisma.user.upsert({
      where: { email },
      update: {
        name,
        phone,
        supabaseId: user.id,
        ...(role ? { role } : {}),
      },
      create: {
        email,
        phone,
        name,
        supabaseId: user.id,
        role: role || "USER",
      },
    });

    return NextResponse.json({
      ok: true,
      user: record,
      admin: isAdminEmail,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
