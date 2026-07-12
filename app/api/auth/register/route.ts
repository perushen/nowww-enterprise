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
    onboarding?: Record<string, unknown>;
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

    // Optional Supabase account
    if (hasSupabase() && body.password) {
      try {
        const supabase = await createClient();
        const { data, error } = await supabase.auth.signUp({
          email,
          password: body.password,
          options: {
            data: {
              full_name: name,
              phone: body.phone,
              role,
            },
          },
        });
        if (error) {
          // If already registered, try sign-in
          const signIn = await supabase.auth.signInWithPassword({
            email,
            password: body.password,
          });
          if (signIn.error) throw error;
          supabaseId = signIn.data.user?.id;
        } else {
          supabaseId = data.user?.id;
        }
        mode = "supabase";
      } catch (e) {
        // Fall back to demo account if Supabase signup fails
        console.warn("[register] supabase fallback", e);
        mode = "demo";
      }
    }

    const user = await registerUser({
      email,
      name,
      phone: body.phone,
      role,
      supabaseId,
      address: {
        ...(body.city ? { city: body.city } : {}),
        ...(body.onboarding ? { onboarding: body.onboarding } : {}),
      },
    });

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
