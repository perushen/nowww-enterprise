type ObjectValue = Record<string, unknown>;
const object = (value: unknown): ObjectValue =>
  value && typeof value === "object" && !Array.isArray(value) ? value as ObjectValue : {};

export type PreflightCheck = { id: string; ok: boolean; detail: string };

/** Read-only evidence checks. Passing cannot certify staffing or customer UAT. */
export function evaluatePilotHealth(payload: unknown, options: { whatsapp: boolean; livePayments: boolean }) {
  const health = object(payload);
  const enterprise = object(health.enterprise);
  const pilot = object(health.pilot);
  const recovery = object(pilot.recoverySweep);
  const checks: PreflightCheck[] = [];
  const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });
  check("database", health.db === "up", "Postgres must be reachable");
  check("configuration", enterprise.ready === true && Array.isArray(enterprise.blocking) && enterprise.blocking.length === 0,
    "Health must report no blocking configuration gaps");
  check("admin", enterprise.adminLocked === true, "Production admin access must be locked");
  check("login", enterprise.emailSignInProven === true && typeof enterprise.emailSignInLastAt === "string",
    "Complete a new and existing account sign-in from a phone; a server receipt alone cannot prove both templates");
  check("payments", enterprise.paymentsConfigured === true, "Selected payment credentials must be configured");
  if (enterprise.paymentProvider === "paystack") {
    check("payment_webhook", enterprise.paystackWebhookProven === true && typeof enterprise.paystackWebhookLastAt === "string",
      "A signed Paystack receipt is required; PAYSTACK_WEBHOOK_CONFIGURED is not proof. Verify it in the current test/live mode");
  } else if (enterprise.paymentProvider === "yoco") {
    check("payment_webhook", enterprise.yocoWebhookProven === true && typeof enterprise.yocoWebhookLastAt === "string",
      "Require a matched signed Yoco receipt in the selected test/live mode; redirects and secret configuration are not payment evidence");
  } else {
    check("payment_provider", false, "The pilot supports Paystack or Yoco; reconcile a different provider before launch");
  }
  if (options.livePayments) check("live_payment_mode", enterprise.paymentMode === "live", "The approved live pilot needs verified live credentials");
  check("recovery", pilot.recoverySweepConfigured === true && recovery.stalled === false &&
    typeof recovery.lastRanAt === "string" && typeof recovery.minutesAgo === "number" && recovery.minutesAgo <= 15,
    "Require a recovery heartbeat within 15 minutes; separately measure dispatch timing against its operational SLA");
  const push = object(health.push);
  check("push", !push.error && push.workerStalled === false && push.schedulerStalled === false &&
    typeof push.workerLastRanAt === "string" && typeof push.abandoned === "number" && push.abandoned === 0,
    "Push must be readable, have a recent scheduler heartbeat, and have no unreviewed abandoned deliveries");
  if (options.whatsapp) {
    const channel = object(health.whatsapp);
    const queue = object(channel.queue);
    check("whatsapp_config", channel.configured === true && channel.inboundConfigured === true,
      "Configure the Meta app secret, verification token, access token and number ID");
    check("whatsapp_webhook", typeof channel.webhookLastAt === "string", "Require a signed delivery routed to this number");
    check("whatsapp_worker", queue.workerStalled === false && typeof queue.workerLastRanAt === "string",
      "The scheduler must call /api/cron/whatsapp; a fast-path response is not recovery evidence");
    check("whatsapp_queue", queue.failed === 0 && queue.reviewRequired === 0 &&
      (queue.pending === 0 || typeof queue.oldestPendingAgeSeconds === "number" && queue.oldestPendingAgeSeconds <= 300),
      "Clear failed/uncertain turns and investigate any backlog older than five minutes");
  }
  return { checks, ok: checks.every((item) => item.ok),
    status: checks.every((item) => item.ok) ? "CHECKS_PASSED_UAT_REQUIRED" : "BLOCKED" };
}
