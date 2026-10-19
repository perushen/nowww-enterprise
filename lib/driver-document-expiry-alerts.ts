import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { evaluateDriverDocumentExpiry, expiryDocumentSelect } from "@/lib/driver-document-expiry";
import type { DriverDocumentExpiryItem } from "@/lib/document-expiry-contract";

/** Engineering reminder window, not a licensing or legal policy. */
export function driverDocumentReminderDays() {
  const configured = process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REMINDER_DAYS;
  if (configured === undefined || configured === "") return 7;
  const parsed = Number(configured);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 90 ? parsed : 7;
}
function calendarDate(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
function dueSoon(item: DriverDocumentExpiryItem, now: Date, days: number) {
  if (item.state !== "CURRENT" || !item.verifiedExpiryDate) return false;
  const until = (Date.parse(`${item.verifiedExpiryDate}T00:00:00Z`) - Date.parse(`${calendarDate(now)}T00:00:00Z`)) / 86_400_000;
  return until >= 0 && until <= days;
}
export function documentExpiryMilestones(documents: DriverDocumentExpiryItem[], now: Date, days = driverDocumentReminderDays()) {
  return documents.flatMap(item => {
    const milestone = item.state === "EXPIRED" ? "expired" : item.state === "REJECTED" ? "rejected" : dueSoon(item, now, days) ? "expiring" : null;
    return milestone && item.documentId ? [{ documentId: item.documentId, reviewVersion: item.expiryReviewVersion, milestone }] : [];
  });
}

const EXPIRY_BATCH_LIMIT = 50;
const CURSOR_NAME = "driver_document_expiry_cursor";
/**
 * Persist only inbox/outbox work, never invoke a push provider here. Cursor and
 * reminders commit together. A failed batch is retried rather than skipped;
 * keyset rotation ensures already-alerted first-page drivers cannot starve later
 * drivers. Repeated runs repair the same durable notification/delivery IDs.
 */
export async function queueDriverDocumentExpiryAlerts(now = new Date()) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${CURSOR_NAME}, 0))`;
    const previous = await tx.opsHeartbeat.findUnique({ where: { name: CURSOR_NAME }, select: { detail: true } });
    const detail = previous?.detail as { afterDriverId?: unknown } | null;
    const after = typeof detail?.afterDriverId === "string" ? detail.afterDriverId : null;
    const rows = await tx.driver.findMany({
      where: { approvalStatus: "APPROVED", ...(after ? { id: { gt: after } } : {}) },
      orderBy: { id: "asc" }, take: EXPIRY_BATCH_LIMIT + 1,
      select: { id: true, userId: true, user: { select: { documents: { select: expiryDocumentSelect } } } },
    });
    const batch = rows.slice(0, EXPIRY_BATCH_LIMIT);
    let alertsEnsured = 0;
    for (const driver of batch) {
      const summary = evaluateDriverDocumentExpiry(driver.user.documents, now);
      for (const alert of documentExpiryMilestones(summary.documents, now)) {
        await createNotification({
          userId: driver.userId, title: "General account update",
          body: "Your driving documents need attention. Open your documents to review the next step.",
          type: "DRIVER_DOCUMENT_EXPIRY", data: { href: "/driver/documents", audience: "GENERAL" },
          idempotencyKey: `driver-document:${alert.documentId}:${alert.reviewVersion}:${alert.milestone}`,
        }, tx);
        alertsEnsured++;
      }
    }
    const hasMore = rows.length > EXPIRY_BATCH_LIMIT;
    const cursor = { afterDriverId: hasMore ? batch[batch.length - 1].id : null };
    await tx.opsHeartbeat.upsert({ where: { name: CURSOR_NAME }, create: { name: CURSOR_NAME, ranAt: now, detail: cursor }, update: { ranAt: now, detail: cursor } });
    return { driversChecked: batch.length, alertsEnsured, batchLimit: EXPIRY_BATCH_LIMIT, hasMore };
  }, { timeout: 30_000 });
}

const QUEUE_LIMIT = 100;
const SCAN_PAGE = 200;
/** Full approved cohort, including OFFLINE. Counts are not taken from the visible queue sample. */
export async function readDriverDocumentExpiryOperations(now = new Date()) {
  return prisma.$transaction(async tx => {
    const counts = { current: 0, expiring: 0, expired: 0, rejected: 0, unknown: 0 };
    const items: Array<{
      id: string; name: string | null; status: string; expiryStatus: keyof typeof counts;
      canReceiveNewJobs: boolean; nextExpiryDate: string | null; pendingReplacement: boolean;
      missingKinds: string[]; pendingKinds: string[];
      nextAction: string; href: string;
    }> = [];
    let after: string | undefined;
    let totalApproved = 0;
    const reminderDays = driverDocumentReminderDays();
    while (true) {
      const rows: Array<Prisma.DriverGetPayload<{ select: {
        id: true; status: true; user: { select: { name: true; documents: { select: typeof expiryDocumentSelect } } };
      } }>> = await tx.driver.findMany({
        where: { approvalStatus: "APPROVED", ...(after ? { id: { gt: after } } : {}) },
        orderBy: { id: "asc" }, take: SCAN_PAGE,
        select: { id: true, status: true, user: { select: { name: true, documents: { select: expiryDocumentSelect } } } },
      });
      for (const driver of rows) {
        totalApproved++;
        const summary = evaluateDriverDocumentExpiry(driver.user.documents, now);
        const alerts = documentExpiryMilestones(summary.documents, now, reminderDays);
        const expiryStatus = alerts.some(item => item.milestone === "rejected") ? "rejected" :
          alerts.some(item => item.milestone === "expired") ? "expired" : summary.state !== "CURRENT" ? "unknown" :
          alerts.some(item => item.milestone === "expiring") ? "expiring" : "current";
        counts[expiryStatus]++;
        if (expiryStatus !== "current" && items.length < QUEUE_LIMIT) items.push({
          id: driver.id, name: driver.user.name, status: driver.status, expiryStatus,
          canReceiveNewJobs: summary.canReceiveNewJobs, nextExpiryDate: summary.nextExpiryDate,
          pendingReplacement: summary.documents.some(item => item.pendingReplacement),
          missingKinds: summary.documents.filter(item => item.state === "MISSING" && item.kind !== "pdp").map(item => item.kind),
          pendingKinds: summary.documents.filter(item => item.state === "PENDING").map(item => item.kind),
          nextAction: expiryStatus === "expired" || expiryStatus === "rejected" ? "Review a replacement document and record the expiry decision." :
            expiryStatus === "expiring" ? "Ask the General to renew and upload the replacement for review." : "Review missing or unverified expiry dates; existing approval alone does not verify them.",
          href: `/admin/approvals?driverId=${encodeURIComponent(driver.id)}#driver-${encodeURIComponent(driver.id)}`,
        });
      }
      if (rows.length < SCAN_PAGE) break;
      after = rows[rows.length - 1].id;
    }
    const totalAttention = totalApproved - counts.current;
    return { checkedAt: now.toISOString(), totalApproved, totalAttention, counts, items, limit: QUEUE_LIMIT, truncated: totalAttention > items.length, reminderDays };
  }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
}
