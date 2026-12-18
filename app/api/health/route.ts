import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { integrationFlags, milestoneReport, stripeMode, paymentMode, paymentProvider, paystackMode, hasPayments, hasSupabase, validateEnv } from "@/lib/env";
import { credentialSource } from "@/lib/ai/vertex";
import { isPublicAdminAllowed } from "@/lib/auth/admin";
import { pilotConfig, chatConfig, chatAttachmentsEnabled } from "@/lib/pilot-config";
import { rewardsConfig } from "@/lib/rewards/config";
import { deliveryHealth } from "@/lib/push/queue";
import { lastWebhookAt } from "@/lib/webhook-receipt";
import { paystackWebhookReceiptScope } from "@/lib/paystack-webhook-evidence";
import { lastEmailSignInAt } from "@/lib/auth/sign-in-receipt";
import { notificationEvidence } from "@/lib/notification-receipt";
import { otpChannelsAvailable } from "@/lib/messaging/otp-delivery";
import { whatsappConfigured } from "@/lib/messaging/whatsapp";
import { whatsappQueueHealth } from "@/lib/messaging/whatsapp-queue";
import { whatsappInboundConfigured } from "@/lib/messaging/whatsapp-inbound";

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
  let pushWorkerLastRanAt: string | null = null;
  if (db === "up") {
    try {
      const beat = await prisma.opsHeartbeat.findUnique({ where: { name: "push-recovery" } });
      if (beat) pushWorkerLastRanAt = beat.ranAt.toISOString();
    } catch { /* Readiness reports absent evidence rather than inventing it. */ }
  }
  const pushSchedulerStalled = !pushWorkerLastRanAt || Date.now() - Date.parse(pushWorkerLastRanAt) > 15 * 60_000;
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

  /**
   * Whether the sweep is RUNNING, which is a different question from whether it
   * is configured, and the only one that matters.
   *
   * `cronConfigured` reads CRON_SECRET in this project. It says nothing about
   * whether anything ever calls the endpoint. Measured on 2026-09-21: the
   * GitHub Actions schedule had produced 79 consecutive green runs that each
   * exited immediately on two unset repository secrets, while this endpoint
   * reported the sweep configured. A worker that is not running writes nothing
   * and errors nothing, so the only way to see it is to look for the receipt it
   * leaves when it does run.
   *
   * Stale is generous on purpose: the documented cadence is five minutes and
   * the daily Vercel backstop is 24 hours apart, so anything past two hours
   * means the frequent path is not working, whatever the backstop is doing.
   */
  /**
   * Whether a provider webhook has actually arrived, which is a different
   * question from whether somebody set a flag saying it would.
   *
   * The legacy flag can assert configuration before the first event. It must
   * never turn that assertion into proof or hide the actual receipt timestamp.
   */
  const webhookOverride = process.env.PAYSTACK_WEBHOOK_CONFIGURED === "true";
  let webhookProven = false;
  let webhookLastAt: string | null = null;
  const configuredPaystackMode = paystackMode();
  const paystackReceiptScope = paystackWebhookReceiptScope(configuredPaystackMode);
  if (db === "up" && paystackReceiptScope) {
    const seen = await lastWebhookAt(paystackReceiptScope);
    if (seen) { webhookProven = true; webhookLastAt = seen.toISOString(); }
  }
  const webhookConfigured = webhookProven || webhookOverride;
  let whatsapp: Awaited<ReturnType<typeof whatsappQueueHealth>> | { error: string } | null = null;
  if (whatsappConfigured()) {
    try { whatsapp = await whatsappQueueHealth(); } catch { whatsapp = { error: "unavailable" }; }
  }

  /**
   * Whether anybody has ever completed an email sign-in here. Supabase's
   * built-in sender is rate limited to a few messages an hour and is not
   * meant for production, and a deployment using it looks entirely healthy
   * from this endpoint: the form accepts the address, Supabase accepts the
   * request, and the message never arrives. Only the round trip tells them
   * apart, so only the round trip is counted.
   */
  let emailSignInLastAt: string | null = null;
  if (db === "up") {
    const seen = await lastEmailSignInAt();
    if (seen) emailSignInLastAt = seen.toISOString();
  }
  const emailSignInProven = emailSignInLastAt !== null;

  /**
   * Whether this deployment has ever told anybody anything.
   *
   * These four were `inAppPolling`, `toastFanout`, `paymentAlerts` and
   * `merchantAck`, all hardcoded `true`, and pilot-ready gated on all four at
   * blocker severity. A blocker reading constants cannot fail. The two that
   * were claims about a browser are gone rather than faked from the server;
   * the two that were claims about notifications are now counted from rows.
   */
  const notifications = db === "up"
    ? await notificationEvidence()
    : { proven: false, lastAt: null, paymentAlertLastAt: null, merchantAckLastAt: null, pushDeliveredLastAt: null };

  const SWEEP_STALE_MINUTES = 120;
  let sweep: { errorCount: number | null; lastRanAt: string | null; minutesAgo: number | null; stalled: boolean; unreadable?: true } =
    { errorCount: null, lastRanAt: null, minutesAgo: null, stalled: false };
  if (db === "up") {
    try {
      const beat = await prisma.opsHeartbeat.findUnique({ where: { name: "recovery" } });
      const minutesAgo = beat ? Math.floor((Date.now() - beat.ranAt.getTime()) / 60_000) : null;
      // A partial sweep also writes a heartbeat. Expose only the count.
      const detail = beat?.detail as { errors?: unknown } | null;
      sweep = {
        errorCount: Array.isArray(detail?.errors) ? detail.errors.length : null,
        lastRanAt: beat ? beat.ranAt.toISOString() : null,
        minutesAgo,
        // Never having run is stalled. A deployment whose sweep has not run
        // once is exactly the case this exists to catch.
        stalled: minutesAgo === null || minutesAgo < 0 || minutesAgo > SWEEP_STALE_MINUTES,
      };
    } catch {
      /**
       * Unreadable is not the same as fine. This used to report
       * `stalled: false`, so a database missing the OpsHeartbeat table -- a
       * migration not yet applied -- read as a healthy sweep, and the blocker
       * that says the sweep has never run disappeared. Production was seen in
       * exactly that state: CRON_SECRET set, `lastRanAt: null`, not stalled.
       */
      sweep = { errorCount: null, lastRanAt: null, minutesAgo: null, stalled: false, unreadable: true };
    }
  }

  // Non-payment maintenance has its own receipt; it never proves refunds or transfers ran.
  let operationsSweep: {
    lastRanAt: string | null; minutesAgo: number | null; stalled: boolean;
    errorCount: number | null; paymentRecoveryDeferred: number | null; unreadable?: true;
  } = { lastRanAt: null, minutesAgo: null, stalled: true, errorCount: null, paymentRecoveryDeferred: null };
  if (db === "up") {
    try {
      const beat = await prisma.opsHeartbeat.findUnique({ where: { name: "operations" } });
      const detail = beat?.detail as { errors?: unknown[]; paymentRecoveryDeferred?: number } | null;
      const minutesAgo = beat ? Math.floor((Date.now() - beat.ranAt.getTime()) / 60_000) : null;
      operationsSweep = {
        lastRanAt: beat?.ranAt.toISOString() ?? null, minutesAgo,
        stalled: minutesAgo === null || minutesAgo < 0 || minutesAgo > 15,
        errorCount: Array.isArray(detail?.errors) ? detail.errors.length : null,
        paymentRecoveryDeferred: typeof detail?.paymentRecoveryDeferred === "number" ? detail.paymentRecoveryDeferred : null,
      };
    } catch { operationsSweep.unreadable = true; }
  }

  /**
   * What stops a release.
   *
   * THE HOLE THIS FIXES. The conditions here used to fire for a live key and for
   * a test key, and said nothing at all when the mode was `unset` -- which is a
   * deployment that cannot take a single payment. So the most severe payment
   * state produced no gap while the most harmless one produced one, and a
   * deployment with no payment credential reported a clean bill of health.
   */
  const blocking: string[] = [
    // Unsafe configuration outranks missing configuration: it can destroy data.
    ...env.hazards,
    ...(paymentMode() === "unset"
      ? [`No ${paymentProvider()} payment credential is configured — checkout is disabled, so nothing can be bought`]
      : []),
    // A live key makes transport pricing refuse to quote unless the pilot area
    // and fares have been signed off, so the two must move together.
    ...(paymentMode() === "live" && process.env.NOWWW_LIVE_TRANSPORT !== "true"
      ? ["The selected payment key is live but NOWWW_LIVE_TRANSPORT is not true — every delivery and ride quote will refuse, because live fares have not been approved"]
      : []),
    ...(publicAdmin
      ? ["ENTERPRISE_DEMO is open — unset ENTERPRISE_DEMO for production admin lock"]
      : []),
    // The same table holds the sweep's heartbeat, the webhook receipt and the
    // sign-in receipt. If it cannot be read, none of the three can ever be
    // proven, and the blockers they would clear can never clear on their own.
    ...(sweep.unreadable
      ? ["Operations receipts cannot be read — the OpsHeartbeat table is missing or unreachable, which usually means database migrations have not been applied. Until it can, the recovery sweep, the Paystack webhook and email sign-in can never be shown to be working."]
      : []),
    ...(cronConfigured && sweep.lastRanAt && !sweep.stalled && sweep.errorCount !== 0
      ? ["The latest recovery sweep reported errors or lacks a result. Check the protected worker logs."]
      : []),
    ...(cronConfigured && sweep.stalled
      ? [
          !operationsSweep.stalled && operationsSweep.errorCount === 0
            ? "Financial recovery is stale — refunds and transfers remain unverified; non-payment offer maintenance runs separately"
            : sweep.lastRanAt
            ? `The recovery sweep last ran ${sweep.minutesAgo} minutes ago — lapsed offers, stuck dispatch, failed refunds and unresolved transfers are not being recovered`
            : "The recovery sweep has never run — nothing is calling /api/cron/recovery, so lapsed offers, stuck dispatch, failed refunds and unresolved transfers are never recovered",
        ]
      : []),
    // Every basket is signed with it. Without it the customer sees "We could
    // not price that basket" and nothing can be ordered, and until now no
    // check said why.
    ...((process.env.NOAH_QUOTE_SECRET?.length ?? 0) < 32
      ? ["NOAH_QUOTE_SECRET missing or under 32 characters — no basket can be priced, so nothing can be ordered"]
      : []),
    ...(!cronConfigured
      ? ["CRON_SECRET missing — neither scheduled worker can run: lapsed offers, stuck dispatch, failed refunds and unresolved transfers are never recovered, and no queued push is ever sent"]
      : []),
    // The webhook that matters is the selected provider's. Asking for a Stripe
    // secret on a Paystack deployment reported a gap nobody could close.
    ...(paymentProvider() === "paystack"
      ? hasPayments() && !webhookConfigured
        ? [
            "No signed Paystack webhook is recorded for the configured mode — a paid order or a completed transfer may never be confirmed. "
              + "Set the webhook URL to /api/webhooks/paystack at the provider; this clears itself the moment one arrives. "
              + "PAYSTACK_WEBHOOK_CONFIGURED=true overrides it.",
          ]
        : []
      : !stripeWebhook
        ? ["STRIPE_WEBHOOK_SECRET missing — card payments may not auto-confirm"]
        : []),
  ];

  /**
   * Advisory rather than blocking, for now. Nothing in the platform sends a
   * one-time code yet -- the handover code is shown to the customer on their
   * own order -- so a missing channel costs nothing today. It becomes blocking
   * the moment anything depends on a code arriving.
   */
  const otpChannels = otpChannelsAvailable();

  /** Worth saying, and not a reason to hold a release. */
  const advisory: string[] = [
    ...(paymentProvider() === "paystack" && webhookOverride && !webhookProven
      ? ["Paystack webhook configuration was asserted by a flag, but no signed receipt proves delivery — test the current provider mode before taking a real payment"]
      : []),
    ...(whatsapp && ("error" in whatsapp || whatsapp.workerStalled)
      ? ["WhatsApp recovery is unverified or stalled — configure /api/cron/whatsapp and check its heartbeat"]
      : []),
    ...(whatsapp && "failed" in whatsapp && (whatsapp.failed || whatsapp.reviewRequired)
      ? [`WhatsApp has ${whatsapp.failed} failed replies and ${whatsapp.reviewRequired} turns needing review — inspect the operator runbook`]
      : []),
    ...(otpChannels.length === 0
      ? ["No message channel is configured — a one-time code cannot be delivered to anyone, so any flow that needs one will fail"]
      : []),
    ...(paymentMode() === "test"
      ? ["The selected payment key is a test key — checkout completes but no real money moves"]
      : []),
    // Advisory, not blocking: a deployment nobody has signed into yet is new,
    // not broken. It becomes the first thing to check the moment a real
    // person cannot get in, which is when a rate-limited sender shows itself.
    ...(hasSupabase() && !emailSignInProven
      ? ["No email sign-in has ever completed on this deployment — the address is accepted and the message may simply never arrive. Supabase's built-in sender is rate limited and not for production; configure custom SMTP before onboarding anyone."]
      : []),
    ...("webPushConfigured" in push && !push.webPushConfigured
      ? ["VAPID keys missing — browser push cannot be sent, so only an open tab sees a notification"]
      : []),
    // A backlog of due sends is the signature of a worker that is not being
    // called at all, which otherwise fails in complete silence.
    ...("workerStalled" in push && push.workerStalled
      ? [`Push deliveries have been due for ${Math.round((push.oldestDueAgeSeconds ?? 0) / 60)} minutes — the push worker is not running, so nobody is being notified`]
      : []),
    ...(cronConfigured && pushSchedulerStalled
      ? ["The push scheduler has no recent heartbeat — call /api/cron/push and verify scheduled runs, even when the queue is empty"]
      : []),
    ...("abandoned" in push && push.abandoned > 0
      ? [`${push.abandoned} push deliveries were abandoned — those recipients were never reached`]
      : []),
  ];
  /**
   * `otpStrippedFromLists` and `bookingsScopedByIdentity` used to sit here as
   * hardcoded `true`. Neither was derived from anything, and no caller read
   * either, so both would have gone on reporting a property the code had
   * stopped having -- the same fault as `ready` being hardcoded `false`, and
   * worse in this direction: a permanently green security claim reads as
   * verified. They are now asserted in tests/handover-otp-exposure.mts, where
   * they can fail. Everything remaining in this object is derived.
   */
  const enterprise = {
    adminLocked: !publicAdmin,
    stripeWebhookConfigured: stripeWebhook,
    otpChannels,
    paystackWebhookProven: webhookProven,
    paystackWebhookLastAt: webhookLastAt,
    paystackWebhookMode: webhookProven ? configuredPaystackMode : null,
    paystackWebhookConfigurationOverride: webhookOverride,
    emailSignInProven,
    emailSignInLastAt,
    liveNotifications: {
      // Derived from rows. `proven` is false until something has actually been
      // sent, which is the honest state of a deployment nobody has ordered from.
      ...notifications,
      // The booking lifecycle, not every notification type: chat, support and
      // OTP messages are deliberately absent. Asserted in tests/health-claims.mts,
      // because an operator reads this as a description of the system, and the
      // list previously named a type whose emitters had been removed.
      lifecycle: [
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
    /**
     * Derived, at last -- but only from what configuration can actually answer.
     *
     * This was hardcoded `false` with the note "configuration and connectivity do
     * not prove a safe release", which is true and made the field useless: the
     * pilot readiness gate treats it as a blocker, so the go/no-go tool was
     * permanently red and therefore ignorable.
     *
     * The honest split is between what stops a release and what merely deserves
     * saying. `ready` is now "nothing blocking is misconfigured", and the name of
     * the other field carries the caveat the original comment was making: config
     * being clean is not the same as the release having been verified. Nothing
     * reachable from here knows whether the journeys were walked.
     */
    ready: blocking.length === 0,
    readinessStatus: blocking.length ? "BLOCKED" : "CONFIG_CLEAN_UNVERIFIED",
    /** What stops a release, as distinct from what is worth mentioning. */
    blocking,
    advisory,
    // Whether production is taking real money. Derived from the key prefix; no
    // part of any key is returned.
    stripeMode: stripeMode(),
    paymentProvider: paymentProvider(),
    paymentMode: paymentMode(),
    paymentsConfigured: hasPayments(),
    // The same fact the blocking list uses, so the two cannot disagree. This
    // read the flag alone, which meant a deployment a signed webhook had
    // actually reached was reported "not configured" to pilot-ready -- ready
    // here, blocked there -- until somebody also set a flag promising it.
    paymentWebhookConfigured: paymentProvider() === "paystack" ? hasPayments() && webhookConfigured : stripeWebhook,
    // How Vertex authenticates, so a silent fallback to keyword search can be
    // diagnosed without reading runtime logs. An enum, never a credential.
    vertexAuth: credentialSource(),
    // How Vertex authenticates. An enum, never a credential.
    vertexCredentialSource: credentialSource(),
    // Kept as the combined list, because a screen and the pilot gate both read
    // it. Severity now lives in `blocking` and `advisory`.
    gaps: [...blocking, ...advisory],
  };

  const [whatsappDeliveryAt, whatsappCustomerInboundAt] = db === "up"
    ? await Promise.all([lastWebhookAt("whatsapp"), lastWebhookAt("whatsapp:customer-inbound")])
    : [null, null];

  return NextResponse.json({
    ok: db === "up",
    service: "nowww-enterprise",
    version: process.env.npm_package_version || "0.1.0",
    db,
    integrations: flags,
    enterprise,
    // The limits actually in force, so they are visible rather than assumed.
    pilot: { ...pilotConfig(), recoverySweepConfigured: cronConfigured, recoverySweep: sweep,
      operationsSweepConfigured: cronConfigured, operationsSweep },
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
    push: { ...push, workerLastRanAt: pushWorkerLastRanAt, schedulerStalled: pushSchedulerStalled },
    whatsapp: { configured: whatsappConfigured(),
      inboundConfigured: whatsappInboundConfigured() && Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim()),
      webhookLastAt: whatsappDeliveryAt?.toISOString() ?? null,
      customerInboundLastAt: whatsappCustomerInboundAt?.toISOString() ?? null,
      queue: whatsapp },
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

