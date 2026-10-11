type ObjectValue = Record<string, unknown>;
const object = (value: unknown): ObjectValue =>
  value && typeof value === "object" && !Array.isArray(value) ? value as ObjectValue : {};

export type PreflightCheck = { id: string; ok: boolean; detail: string };

/** Read-only evidence checks. Passing cannot certify staffing or customer UAT. */
export function evaluatePilotHealth(payload: unknown, options: { whatsapp: boolean; livePayments: boolean }, now = Date.now()) {
  const health = object(payload);
  const enterprise = object(health.enterprise);
  const pilot = object(health.pilot);
  const recovery = object(pilot.recoverySweep);
  const checks: PreflightCheck[] = [];
  const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });
  const recent = (value: unknown, maxAgeMs = Infinity) => {
    const at = typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isFinite(now) && Number.isFinite(at) && at >= 0 && at <= now + 60_000 && now - at <= maxAgeMs;
  };
  check("database", health.db === "up", "Postgres must be reachable");
  check("configuration", enterprise.ready === true && Array.isArray(enterprise.blocking) && enterprise.blocking.length === 0,
    "Health must report no blocking configuration gaps");
  check("admin", enterprise.adminLocked === true, "Production admin access must be locked");
  check("login", enterprise.emailSignInProven === true && recent(enterprise.emailSignInLastAt),
    "Complete a new and existing account sign-in from a phone; a server receipt alone cannot prove both templates");
  check("payments", enterprise.paymentsConfigured === true, "Selected payment credentials must be configured");
  if (enterprise.paymentProvider === "paystack") {
    check("payment_webhook", enterprise.paystackWebhookProven === true && recent(enterprise.paystackWebhookLastAt, 7 * 86400_000) &&
      ["test", "live"].includes(String(enterprise.paymentMode)) && enterprise.paystackWebhookMode === enterprise.paymentMode,
      "Require a matched authoritative Paystack receipt within seven days in the current test/live mode; a signature, connection or flag alone is not commerce proof");
  } else {
    check("payment_provider", false, "The approved pilot uses Paystack; reconcile a different provider before launch");
  }
  if (options.livePayments) check("live_payment_mode", enterprise.paymentMode === "live", "The approved live pilot needs verified live credentials");
  check("recovery", pilot.recoverySweepConfigured === true && recovery.stalled === false &&
    recent(recovery.lastRanAt, 15 * 60_000) && typeof recovery.minutesAgo === "number" &&
    Number.isFinite(recovery.minutesAgo) && recovery.minutesAgo >= 0 && recovery.minutesAgo <= 15,
    "Require a recovery heartbeat within 15 minutes; separately measure dispatch timing against its operational SLA");
  const push = object(health.push);
  check("push", !push.error && push.workerStalled === false && push.schedulerStalled === false &&
    recent(push.workerLastRanAt, 15 * 60_000) && push.abandoned === 0,
    "Push must be readable, have a recent scheduler heartbeat, and have no unreviewed abandoned deliveries");
  if (options.whatsapp) {
    const channel = object(health.whatsapp);
    const queue = object(channel.queue);
    check("whatsapp_config", channel.configured === true && channel.inboundConfigured === true,
      "Configure the Meta app secret, verification token, access token and number ID");
    check("whatsapp_webhook", recent(channel.webhookLastAt), "Require a signed delivery routed to this number");
    check("whatsapp_worker", queue.workerStalled === false && recent(queue.workerLastRanAt, 15 * 60_000),
      "The scheduler must call /api/cron/whatsapp; a fast-path response is not recovery evidence");
    check("whatsapp_queue", queue.failed === 0 && queue.reviewRequired === 0 &&
      (queue.pending === 0 || typeof queue.pending === "number" && Number.isSafeInteger(queue.pending) && queue.pending > 0 &&
        typeof queue.oldestPendingAgeSeconds === "number" && Number.isFinite(queue.oldestPendingAgeSeconds) &&
        queue.oldestPendingAgeSeconds >= 0 && queue.oldestPendingAgeSeconds <= 300),
      "Clear failed/uncertain turns and investigate any backlog older than five minutes");
  }
  return { checks, ok: checks.every((item) => item.ok),
    status: checks.every((item) => item.ok) ? "CHECKS_PASSED_UAT_REQUIRED" : "BLOCKED" };
}
