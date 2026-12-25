type ObjectValue = Record<string, unknown>;
const object = (value: unknown): ObjectValue =>
  value && typeof value === "object" && !Array.isArray(value) ? value as ObjectValue : {};

export type PreflightCheck = { id: string; ok: boolean; detail: string };

const MAX_WORKER_AGE_MS = 15 * 60_000;
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const evidenceAge = (value: unknown, now: number): number =>
  typeof value === "string" ? now - Date.parse(value) : NaN;

/** Read-only evidence checks. Passing cannot certify staffing or customer UAT. */
export function evaluatePilotHealth(payload: unknown, options: { whatsapp: boolean; livePayments: boolean; nowMs?: number }) {
  const health = object(payload);
  const enterprise = object(health.enterprise);
  const pilot = object(health.pilot);
  const recovery = object(pilot.recoverySweep);
  const checks: PreflightCheck[] = [];
  const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });
  const now = options.nowMs ?? Date.now();
  const observed = (value: unknown) => {
    const age = evidenceAge(value, now);
    return Number.isFinite(age) && age >= 0;
  };
  const recent = (value: unknown) => {
    const age = evidenceAge(value, now);
    return Number.isFinite(age) && age >= 0 && age <= MAX_WORKER_AGE_MS;
  };
  check("service", health.service === "nowww-enterprise", "The receipt must identify NOWWW Enterprise");
  check("database", health.ok === true && health.db === "up", "Health must explicitly confirm Postgres is reachable");
  check("configuration", enterprise.ready === true && enterprise.readinessStatus === "CONFIG_CLEAN_UNVERIFIED" && Array.isArray(enterprise.blocking) && enterprise.blocking.length === 0,
    "Health must report no blocking configuration gaps");
  check("admin", enterprise.adminLocked === true, "Production admin access must be locked");
  check("login", enterprise.emailSignInProven === true && observed(enterprise.emailSignInLastAt),
    "Complete a new and existing account sign-in from a phone; a server receipt alone cannot prove both templates");
  check("payments", enterprise.paymentsConfigured === true, "Selected payment credentials must be configured");
  if (enterprise.paymentProvider === "paystack") {
    const mode = enterprise.paymentMode;
    check("payment_webhook", (mode === "test" || mode === "live") && enterprise.paystackWebhookMode === mode &&
      enterprise.paystackWebhookProven === true && observed(enterprise.paystackWebhookLastAt),
      "Require a signed Paystack receipt recorded in this payment mode; an override or older unscoped receipt is not proof");
  } else {
    check("payment_provider", false, "The approved pilot uses Paystack; reconcile a different provider before launch");
  }
  if (options.livePayments) check("live_payment_mode", enterprise.paymentMode === "live", "The approved live pilot needs verified live credentials");
  check("recovery", pilot.recoverySweepConfigured === true && recovery.stalled === false && !recovery.unreadable &&
    recovery.errorCount === 0 && recent(recovery.lastRanAt) && count(recovery.minutesAgo) && recovery.minutesAgo <= 15,
    "Require a successful recovery run within 15 minutes. Verify dispatch timing separately.");
  const push = object(health.push);
  check("push", !push.error && push.workerStalled === false && push.schedulerStalled === false &&
    recent(push.workerLastRanAt) && push.abandoned === 0,
    "Push must be readable, have a recent scheduler heartbeat, and have no unreviewed abandoned deliveries");
  if (options.whatsapp) {
    const channel = object(health.whatsapp);
    const queue = object(channel.queue);
    check("whatsapp_config", channel.configured === true && channel.inboundConfigured === true,
      "Configure the Meta app secret, verification token, access token and number ID");
    check("whatsapp_webhook", observed(channel.webhookLastAt), "Require a signed delivery routed to this number");
    check("whatsapp_customer_inbound", observed(channel.customerInboundLastAt),
      "Require a newly stored customer message; signed status or duplicate deliveries do not qualify");
    check("whatsapp_worker", queue.workerStalled === false && recent(queue.workerLastRanAt),
      "The scheduler must call /api/cron/whatsapp; a fast-path response is not recovery evidence");
    check("whatsapp_queue", queue.failed === 0 && queue.reviewRequired === 0 && count(queue.pending) &&
      (queue.pending === 0 || count(queue.oldestPendingAgeSeconds) && queue.oldestPendingAgeSeconds <= 300),
      "Clear failed/uncertain turns and investigate any backlog older than five minutes");
  }
  return { checks, ok: checks.every((item) => item.ok),
    status: checks.every((item) => item.ok) ? "CHECKS_PASSED_UAT_REQUIRED" : "BLOCKED" };
}


