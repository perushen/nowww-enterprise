import type { Prisma } from "@prisma/client";
import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { registerUser, type AppRole } from "@/lib/auth/identity";
import { hasSupabase } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES: AppRole[] = ["USER", "VENDOR", "DRIVER"];

/**
 * Unified multi-role registration.
 * Works with Supabase (when configured) or pure demo Prisma accounts.
 *
 * POST { email, name, phone?, password?, role: USER|VENDOR|DRIVER,
 *        businessName?, vehicle?, services? }
 */
export async function POST(req: Request) {
  let body: {
    email?: string;
    name?: string;
    phone?: string;
    password?: string;
    role?: string;
    businessName?: string;
    vehicle?: string;
    services?: string[];
    city?: string;
    onboarding?: Prisma.InputJsonObject;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const email = body.email?.trim().toLowerCase();
  const name = body.name?.trim();
  const role = (body.role?.toUpperCase() || "USER") as AppRole;

  if (!email || !name) {
    return NextResponse.json(
      { error: "email and name are required" },
      { status: 400 },
    );
  }
  if (!ROLES.includes(role)) {
    return NextResponse.json(
      { error: "role must be USER, VENDOR, or DRIVER" },
      { status: 400 },
    );
  }

  if (role === "VENDOR" && !body.businessName?.trim()) {
    return NextResponse.json(
      { error: "businessName required for merchants" },
      { status: 400 },
    );
  }
  if (role === "DRIVER" && !body.vehicle?.trim()) {
    return NextResponse.json(
      { error: "vehicle required for drivers" },
      { status: 400 },
    );
  }

  try {
    let supabaseId: string | undefined;
    let mode: "supabase" | "demo" = "demo";

    if (hasSupabase()) {
      const supabase = await createClient();
      const { data: current } = await supabase.auth.getUser();
      if (current.user?.email_confirmed_at && current.user.email?.toLowerCase() === email) {
        // A verified actor may finish onboarding after following the email link.
        supabaseId = current.user.id;
      } else {
        if (!body.password) {
          return NextResponse.json({ error: "Password required" }, { status: 400 });
        }
        const { data, error } = await supabase.auth.signUp({
          email, password: body.password,
          options: { data: { full_name: name, phone: body.phone } },
        });
        if (error) {
          return NextResponse.json({ error: "Registration could not be completed" }, { status: 400 });
        }
        if (!data.session || !data.user?.email_confirmed_at) {
          return NextResponse.json({
            ok: true, mode: "supabase", requiresEmailVerification: true,
            onboarded: false, message: "Check your email to verify your account, then sign in.",
          }, { status: 202 });
        }
        supabaseId = data.user.id;
      }
      mode = "supabase";
    } else if (!isLocalDemoAllowed()) {
      return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 });
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && (!supabaseId || existing.supabaseId !== supabaseId ||
      (existing.role !== "USER" && existing.role !== role))) {
      return NextResponse.json({ error: "Account exists; sign in to manage your profile" }, { status: 409 });
    }
    const address = {
      ...(existing?.address && typeof existing.address === "object" && !Array.isArray(existing.address)
        ? existing.address : {}),
      ...(body.city ? { city: body.city } : {}),
      ...(body.onboarding ? { onboarding: body.onboarding } : {}),
    };
    const user = existing
      ? await prisma.user.update({
          // Retain the verified subject and role precondition in the write predicate.
          where: { id: existing.id, supabaseId, role: existing.role },
          data: { name, ...(body.phone?.trim() ? { phone: body.phone.trim() } : {}), role, address },
        })
      : await registerUser({ email, name, phone: body.phone, role, supabaseId, address });

    let vendor = null;
    let driver = null;

    if (role === "VENDOR") {
      const services = (body.services?.length
        ? body.services
        : ["GROCERY", "DELIVERY"]) as (
        | "GROCERY"
        | "DELIVERY"
        | "RIDE"
        | "HOTEL"
        | "FLIGHT"
        | "PHARMACY"
        | "LIQUOR"
        | "CANNABIS"
        | "FASHION"
        | "BEAUTY"
        | "OTHER"
      )[];

      vendor = await prisma.vendor.upsert({
        where: { userId: user.id },
        update: {
          businessName: body.businessName!.trim(),
          services,
        },
        create: {
          userId: user.id,
          businessName: body.businessName!.trim(),
          services,
        },
      });
    }

    if (role === "DRIVER") {
      driver = await prisma.driver.upsert({
        where: { userId: user.id },
        update: {
          vehicle: body.vehicle!.trim(),
          status: "OFFLINE",
        },
        create: {
          userId: user.id,
          vehicle: body.vehicle!.trim(),
          status: "OFFLINE",
          currentLat: -29.8587,
          currentLng: 31.0218,
        },
      });
    }

    return NextResponse.json(
      {
        ok: true,
        mode,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          phone: user.phone,
          role: user.role,
        },
        vendor,
        driver,
        onboarded: true,
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[api/auth/register]", err);
    return NextResponse.json(
      { error: getErrorMessage(err, "Registration failed") },
      { status: 500 },
    );
  }
}
