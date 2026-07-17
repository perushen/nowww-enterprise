import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { integrationFlags, milestoneReport, validateEnv } from "@/lib/env";
import { isPublicAdminAllowed } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db: "up" | "down" = "down";
  let dbError: string | undefined;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = "up";
  } catch (e) {
    db = "down";
    dbError = e instanceof Error ? e.message : "db error";
  }

  const env = validateEnv(false);
  const flags = integrationFlags();
  const milestones = milestoneReport().map((m) =>
    m.id === "prisma" && db === "up"
      ? { ...m, status: "done" as const, detail: "Postgres reachable" }
      : m,
  );

  const done = milestones.filter((m) => m.status === "done").length;
  const total = milestones.length;

  const publicAdmin = isPublicAdminAllowed();
  const stripeWebhook = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const enterprise = {
    adminLocked: !publicAdmin,
    otpStrippedFromLists: true,
    bookingsScopedByIdentity: true,
    stripeWebhookConfigured: stripeWebhook,
    ozowConfigured: flags.ozow,
    liveNotifications: {
      inAppPolling: true,
      toastFanout: true,
      paymentAlerts: true,
      merchantAck: true,
      lifecycle: [
        "BOOKING_CREATED",
        "ORDER_PLACED",
        "JOB_REQUEST",
        "PAYMENT_RECEIVED",
        "ORDER_PAID",
        "JOB_PAID",
        "MERCHANT_ACCEPTED",
        "DRIVER_ASSIGNED",
        "TRIP_STARTED",
        "DRIVER_ARRIVED",
        "TRIP_COMPLETED",
        "BOOKING_CANCELLED",
      ],
      ecosystems: ["CUSTOMER", "MERCHANT", "GENERAL"],
    },
    ready:
      db === "up" &&
      flags.database &&
      flags.stripe &&
      !publicAdmin &&
      stripeWebhook,
    gaps: [
      ...(publicAdmin
        ? [
            "ENTERPRISE_DEMO is open — unset ENTERPRISE_DEMO for production admin lock",
          ]
        : []),
      ...(!stripeWebhook
        ? ["STRIPE_WEBHOOK_SECRET missing — card payments may not auto-confirm"]
        : []),
      ...(!flags.ozow
        ? ["Ozow Instant EFT not configured (optional for SA EFT)"]
        : []),
      "SMS / FCM push is optional — in-app + browser notifications are live",
    ],
  };

  return NextResponse.json({
    ok: db === "up",
    service: "nowww-enterprise",
    version: process.env.npm_package_version || "0.1.0",
    db,
    dbError,
    integrations: flags,
    enterprise,
    env: {
      ok: env.ok,
      missingRequired: env.missingRequired,
      missingOptional: env.missingOptional,
    },
    milestones: {
      complete: done,
      total,
      percent: Math.round((done / total) * 100),
      items: milestones,
    },
    time: new Date().toISOString(),
  });
}
