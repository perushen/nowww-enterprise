import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { integrationFlags, milestoneReport, stripeMode, paymentMode, paymentProvider, hasPayments, validateEnv } from "@/lib/env";
import { credentialSource } from "@/lib/ai/vertex";
import { isPublicAdminAllowed } from "@/lib/auth/admin";
import { pilotConfig, chatConfig, chatAttachmentsEnabled } from "@/lib/pilot-config";
import { rewardsConfig } from "@/lib/rewards/config";
import { deliveryHealth } from "@/lib/push/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db: "up" | "down" = "down";
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = "up";
  } catch (e) {
    db = "down";
    console.error("[health] database unavailable", e instanceof Error ? e.name : "error");
  }

  const env = validateEnv(false);
  // A notification that was created is not evidence that anyone was told.
  let push: Awaited<ReturnType<typeof deliveryHealth>> | { error: string };
  try {
    push = await deliveryHealth();
  } catch {
    push = { error: "unavailable" };
  }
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
  const cronConfigured = Boolean(process.env.CRON_SECRET?.trim());
  const enterprise = {
    adminLocked: !publicAdmin,
    otpStrippedFromLists: true,
    bookingsScopedByIdentity: true,
    stripeWebhookConfigured: stripeWebhook,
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
        "MERCHANT_ACCEPTED",
        "DRIVER_ASSIGNED",
        "TRIP_STARTED",
        "DRIVER_ARRIVED",
        "TRIP_COMPLETED",
        "BOOKING_CANCELLED",
      ],
      ecosystems: ["CUSTOMER", "MERCHANT", "GENERAL"],
    },
    // Configuration and connectivity do not prove a safe release.
    ready: false,
    readinessStatus: "NOT_VERIFIED",
    // Whether production is taking real money. Derived from the key prefix; no
    // part of any key is returned.
    stripeMode: stripeMode(),
    paymentProvider: paymentProvider(),
    paymentMode: paymentMode(),
    paymentsConfigured: hasPayments(),
    paymentWebhookConfigured: paymentProvider() === "paystack" ? hasPayments() && process.env.PAYSTACK_WEBHOOK_CONFIGURED === "true" : Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    // How Vertex authenticates, so a silent fallback to keyword search can be
    // diagnosed without reading runtime logs. An enum, never a credential.
    vertexAuth: credentialSource(),
    // How Vertex authenticates. An enum, never a credential.
    vertexCredentialSource: credentialSource(),
    gaps: [
      // Unsafe configuration outranks missing configuration: it can destroy data.
      ...env.hazards,
      // A live key makes transport pricing refuse to quote unless the pilot area
      // and fares have been signed off, so the two must move together.
      ...(paymentMode() === "live" && process.env.NOWWW_LIVE_TRANSPORT !== "true"
        ? ["The selected payment key is live but NOWWW_LIVE_TRANSPORT is not true — every delivery and ride quote will refuse, because live fares have not been approved"]
        : []),
      ...(paymentMode() === "test"
        ? ["The selected payment key is a test key — checkout completes but no real money moves"]
        : []),
      ...(publicAdmin
        ? [
            "ENTERPRISE_DEMO is open — unset ENTERPRISE_DEMO for production admin lock",
          ]
        : []),
      ...(!stripeWebhook
        ? ["STRIPE_WEBHOOK_SECRET missing — card payments may not auto-confirm"]
        : []),
      ...(!cronConfigured
        ? ["CRON_SECRET missing — neither scheduled worker can run: lapsed offers, stuck dispatch and failed refunds are never recovered, and no queued push is ever sent"]
        : []),
      ...("webPushConfigured" in push && !push.webPushConfigured
        ? ["VAPID keys missing — browser push cannot be sent, so only an open tab sees a notification"]
        : []),
      // A backlog of due sends is the signature of a worker that is not being
      // called at all, which otherwise fails in complete silence.
      ...("workerStalled" in push && push.workerStalled
        ? [`Push deliveries have been due for ${Math.round((push.oldestDueAgeSeconds ?? 0) / 60)} minutes — the push worker is not running, so nobody is being notified`]
        : []),
      ...("abandoned" in push && push.abandoned > 0
        ? [`${push.abandoned} push deliveries were abandoned — those recipients were never reached`]
        : []),
    ],
  };

  return NextResponse.json({
    ok: db === "up",
    service: "nowww-enterprise",
    version: process.env.npm_package_version || "0.1.0",
    db,
    integrations: flags,
    enterprise,
    // The limits actually in force, so they are visible rather than assumed.
    pilot: { ...pilotConfig(), recoverySweepConfigured: cronConfigured },
    // Retention and closure are promises made to two identifiable people, so the
    // values in force are reported rather than assumed — and so is the sweep that
    // keeps them, because an unset CRON_SECRET reads as what it is: conversations
    // that are never deleted.
    chat: {
      ...chatConfig(),
      attachmentsEnabled: chatAttachmentsEnabled(),
      retentionSweepConfigured: cronConfigured,
    },
    // Whether the platform is giving anything away, and at what rates. Reported
    // because "rewards are off" and "rewards are on at 5%" look identical from
    // outside, and only one of them costs money.
    rewards: { ...rewardsConfig(), approvedCommercialPolicy: false },
    push,
    env: {
      ok: env.ok,
      missingRequired: env.missingRequired,
      missingOptional: env.missingOptional,
      hazards: env.hazards,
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
