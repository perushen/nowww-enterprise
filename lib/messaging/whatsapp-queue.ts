import { whatsappCommerceCommand } from "@/lib/messaging/whatsapp-commerce";
import { canSendWhatsAppReceipt } from "@/lib/messaging/whatsapp-receipts";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type WhatsAppInbox } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { controlRoomEnabled } from "@/lib/control-room";
import { appUrl } from "@/lib/env";
import { logEvent } from "@/lib/observability";
import { EMERGENCY_LINE } from "@/lib/safety-notice";
import { linkCodeIn } from "@/lib/messaging/whatsapp-link";
import { handleWhatsAppTurn } from "@/lib/messaging/whatsapp-turn";
import { sendWhatsAppReply, whatsappConfigured, whatsappReplyParts } from "@/lib/messaging/whatsapp";
import type { InboundMessage } from "@/lib/messaging/whatsapp-inbound";

const DAY = 86_400_000;
// Longer than either entry point's 180-second execution budget. No live holder
// should overlap its recovery. Fenced writes still refuse an expired holder.
const LEASE_MS = 300_000;
const MAX_COMPOSE_ATTEMPTS = 3;
const MAX_SEND_ATTEMPTS = 5;
const ACTIVE = ["PENDING", "PROCESSING", "READY"];

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** Must finish before returning 200 to Meta. A failure deliberately causes a retry. */
export async function enqueueWhatsAppMessages(messages: InboundMessage[], now = new Date()) {
  if (!messages.length) return { inserted: 0 };
  const result = await prisma.whatsAppInbox.createMany({
    data: messages.map((message) => ({
      id: hash(message.messageId), phoneKey: hash(message.from), phone: message.from,
      payload: message as unknown as Prisma.InputJsonValue,
      // Never extend the service window because a payload arrived late or had
      // a future timestamp. A redelivery leaves the original row unchanged.
      serviceWindowEndsAt: new Date(Math.min(now.getTime(), message.timestamp * 1000) + DAY),
      nextAttemptAt: now, createdAt: now,
    })),
    skipDuplicates: true,
  });
  return { inserted: result.count };
}

/**
 * An atomic lease of the oldest unfinished message for a conversation.
 * SKIP LOCKED lets separate conversations proceed concurrently. The predecessor
 * check includes delayed retries and existing leases, so a later turn cannot
 * overtake the first one on another instance. Provider IDs are never raw keys.
 */
async function claim(now: Date): Promise<WhatsAppInbox | null> {
  const token = randomUUID();
  const until = new Date(now.getTime() + LEASE_MS);
  const rows = await prisma.$queryRaw<WhatsAppInbox[]>`
    WITH candidate AS (
      SELECT m."id" FROM "WhatsAppInbox" m
      WHERE m."status" IN ('PENDING', 'PROCESSING', 'READY')
        AND m."nextAttemptAt" <= ${now}
        AND (m."leaseUntil" IS NULL OR m."leaseUntil" <= ${now})
        AND NOT EXISTS (
          SELECT 1 FROM "WhatsAppInbox" earlier
          WHERE earlier."phoneKey" = m."phoneKey"
            AND earlier."sequence" < m."sequence"
            AND earlier."status" IN ('PENDING', 'PROCESSING', 'READY')
        )
      ORDER BY m."sequence"
      FOR UPDATE OF m SKIP LOCKED LIMIT 1
    )
    UPDATE "WhatsAppInbox" m SET "leaseToken" = ${token},
      "leaseUntil" = ${until}, "updatedAt" = ${now}
    FROM candidate WHERE m."id" = candidate."id" RETURNING m.*
  `;
  return rows[0] ?? null;
}

/** No stale worker can finish, release or overwrite a newer worker's lease. */
async function save(row: WhatsAppInbox, data: Prisma.WhatsAppInboxUpdateManyMutationInput) {
  const result = await prisma.whatsAppInbox.updateMany({
    where: { id: row.id, leaseToken: row.leaseToken, leaseUntil: { gt: new Date() } },
    data: { ...data, updatedAt: new Date() },
  });
  if (result.count !== 1) throw new Error("WhatsAppLeaseLost");
}

async function finish(row: WhatsAppInbox, status: string, lastError: string | null = null) {
  await save(row, {
    status, lastError, completedAt: new Date(), leaseToken: null, leaseUntil: null,
    // Keep only the deduplication/operational receipt, not the conversation.
    phone: null, payload: Prisma.DbNull, reply: null,
  });
}

function fallback(uncertain: boolean) {
  return uncertain
    ? `I couldn't confirm the result of that message. Please check NOWWW or contact support before repeating an action: ${appUrl()}/support. ${EMERGENCY_LINE}`
    : `Sorry, I couldn't answer that just now. Please try again on NOWWW: ${appUrl()}/agent. ${EMERGENCY_LINE}`;
}

async function release(row: WhatsAppInbox, lastError: string, attempt: number) {
  await save(row, {
    lastError, leaseToken: null, leaseUntil: null,
    nextAttemptAt: new Date(Date.now() + Math.min(300_000, 15_000 * 2 ** (attempt - 1))),
  });
}

/**
 * Never replay a potentially consequential turn after an ambiguous failure.
 * Linking, pending tools and any enabled/in-progress Control Room path require
 * manual review instead. Retry only anonymous discovery with no pending action.
 */
async function retrySafe(message: InboundMessage) {
  const thread = await prisma.whatsAppThread.findUnique({ where: { phone: message.from } });
  const flow = thread?.flow as { kind?: unknown; checkout?: unknown } | null;
  return !flow?.checkout && !whatsappCommerceCommand(message.text) && !controlRoomEnabled() && !linkCodeIn(message.text) &&
    !/^\s*(unlink|call|cancel|status|sos|help|security|ambulance|police|fire|tow)\b/i.test(message.text) && !thread?.pendingTool &&
    (!flow || flow.kind === "noah");
}

type QueueDependencies = {
  turn?: typeof handleWhatsAppTurn;
  send?: typeof sendWhatsAppReply;
};

/** Drain a bounded batch. The scheduler recovers work if after() never runs. */
export async function flushWhatsAppInbox(
  limit = 5,
  dependencies: QueueDependencies = {},
  budgetMs = 120_000,
) {
  const stats = { claimed: 0, completed: 0, deferred: 0, expired: 0, reviewRequired: 0, failed: 0 };
  const started = Date.now();
  const turn = dependencies.turn ?? handleWhatsAppTurn;
  const send = dependencies.send ?? sendWhatsAppReply;

  // Expire payloads even when a failed/slow predecessor would otherwise block
  // this conversation. Never remove an active holder's data underneath it.
  const now = new Date();
  const expired = await prisma.whatsAppInbox.updateMany({
    where: { status: { in: ACTIVE }, serviceWindowEndsAt: { lte: now },
      OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] },
    data: { status: "EXPIRED", phone: null, payload: Prisma.DbNull, reply: null,
      completedAt: now, leaseToken: null, leaseUntil: null, lastError: "service_window_expired" },
  });
  stats.expired += expired.count;
  await prisma.whatsAppInbox.deleteMany({
    where: { status: { notIn: ACTIVE }, createdAt: { lt: new Date(now.getTime() - 7 * DAY) } },
  });
  if (!whatsappConfigured()) return { ...stats, configured: false };

  for (let i = 0; i < Math.min(20, Math.max(0, limit)) && Date.now() - started < budgetMs; i++) {
    const row = await claim(new Date());
    if (!row) break;
    stats.claimed++;
    try {
      if (row.serviceWindowEndsAt.getTime() <= Date.now()) {
        await finish(row, "EXPIRED", "service_window_expired"); stats.expired++; continue;
      }
      if (row.status !== "READY") {
        // A PROCESSING row means its previous holder stopped before saving the
        // reply. Side effects might already have happened: never guess they did not.
        if (row.status === "PROCESSING" && (!row.safeToRetry || row.attempts >= MAX_COMPOSE_ATTEMPTS)) {
          row.reply = fallback(!row.safeToRetry); row.reviewRequired = !row.safeToRetry;
          await save(row, { status: "READY", reply: row.reply,
            reviewRequired: row.reviewRequired, lastError: "interrupted_turn" });
        } else {
          if (!row.payload || !row.phone) {
            await finish(row, "FAILED", "missing_payload"); stats.failed++; continue;
          }
          const message = row.payload as unknown as InboundMessage;
          row.safeToRetry = await retrySafe(message);
          row.attempts++;
          await save(row, { status: "PROCESSING", safeToRetry: row.safeToRetry, attempts: row.attempts });
          try {
            const reply = await turn(message, undefined, undefined, { durableInbox: true });
            row.reply = reply.text; row.acted = reply.acted;
            if (reply.ownerUserId) row.payload = { kind: "account_reply", userId: reply.ownerUserId };
            // A reply-send retry reads this result. It never calls the turn again.
            await save(row, { status: "READY", reply: row.reply, acted: row.acted, ...(reply.ownerUserId ? { payload: row.payload as Prisma.InputJsonValue } : {}) });
          } catch {
            if (row.safeToRetry && row.attempts < MAX_COMPOSE_ATTEMPTS) {
              await save(row, { status: "PENDING" });
              await release(row, "turn_failed", row.attempts); stats.deferred++; continue;
            }
            row.reply = fallback(!row.safeToRetry); row.reviewRequired = !row.safeToRetry;
            await save(row, { status: "READY", reply: row.reply,
              reviewRequired: row.reviewRequired, lastError: "turn_failed" });
          }
        }
      }
      if (!row.reply) { await finish(row, "SENT"); stats.completed++; continue; }
      const parts = whatsappReplyParts(row.reply);
      row.sendAttempts++;
      await save(row, { sendAttempts: row.sendAttempts });
      let deferred = false;
      for (let part = row.replyPart; part < parts.length; part++) {
        // Each part is checked immediately before sending. Do not extend an
        // old message's window with a later message, or start a new conversation.
        if (Date.now() + 10_000 >= row.serviceWindowEndsAt.getTime()) {
          await finish(row, "EXPIRED", "service_window_expired"); stats.expired++; deferred = true; break;
        }
        if (!(await canSendWhatsAppReceipt(row))) {
          await finish(row, "SUPPRESSED", "receipt_identity_or_payment_changed"); deferred = true; break;
        }
        // Verify ownership before an external effect as well as after it.
        await save(row, {});
        const result = await send({ phone: row.phone!, text: parts[part] });
        if (!result.ok) {
          if (result.retryable && row.sendAttempts < MAX_SEND_ATTEMPTS) {
            await release(row, "send_retryable", row.sendAttempts); stats.deferred++;
          } else {
            await finish(row, row.reviewRequired ? "REVIEW" : "FAILED", "send_failed"); stats.failed++;
          }
          deferred = true; break;
        }
        row.replyPart = part + 1;
        await save(row, { replyPart: row.replyPart });
      }
      if (!deferred) {
        await finish(row, row.reviewRequired ? "REVIEW" : "SENT"); stats.completed++;
        if (row.reviewRequired) stats.reviewRequired++;
      }
    } catch {
      // Leave the leased record for recovery. No number, message, model output
      // or database/provider exception is placed in the log.
      stats.failed++;
      logEvent("error", "whatsapp_queue", { requestId: row.leaseToken || "worker", outcome: "lease_or_database_failure" });
    }
  }
  await prisma.opsHeartbeat.upsert({
    where: { name: "whatsapp" },
    create: { name: "whatsapp", ranAt: new Date(), detail: stats },
    update: { ranAt: new Date(), detail: stats },
  });
  return { ...stats, configured: true };
}

/** Counts and timestamps only. This public health result contains no chat data. */
export async function whatsappQueueHealth() {
  const [pending, failed, reviewRequired, oldest, beat] = await Promise.all([
    prisma.whatsAppInbox.count({ where: { status: { in: ACTIVE } } }),
    prisma.whatsAppInbox.count({ where: { status: "FAILED" } }),
    prisma.whatsAppInbox.count({ where: { reviewRequired: true } }),
    prisma.whatsAppInbox.findFirst({ where: { status: { in: ACTIVE } },
      orderBy: { sequence: "asc" }, select: { createdAt: true } }),
    prisma.opsHeartbeat.findUnique({ where: { name: "whatsapp-recovery" } }),
  ]);
  return {
    pending, failed, reviewRequired,
    oldestPendingAgeSeconds: oldest ? Math.max(0, Math.floor((Date.now() - oldest.createdAt.getTime()) / 1000)) : null,
    workerLastRanAt: beat?.ranAt.toISOString() ?? null,
    workerStalled: !beat || Date.now() - beat.ranAt.getTime() > 15 * 60_000,
  };
}
