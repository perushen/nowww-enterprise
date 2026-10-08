import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { linkedUserId } from "@/lib/messaging/whatsapp-link";
import { appUrl } from "@/lib/env";
import { formatZar } from "@/lib/utils";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const receiptId = (bookingId: string) => hash(`nowww:whatsapp:payment-receipt:${bookingId}`);
type Receipt = { kind: "payment_receipt"; bookingId: string; userId: string; testMode: boolean };
const payloadOf = (value: unknown): Receipt | null => {
  const receipt = value as Receipt | null;
  return receipt?.kind === "payment_receipt" && typeof receipt.bookingId === "string" && typeof receipt.userId === "string" ? receipt : null;
};

/** Save before handing out a payment link. One outbox row per confirmed order. */
export async function prepareWhatsAppReceipt(input: {
  bookingId: string; userId: string; phone: string; timestamp: number; testMode: boolean;
}) {
  const now = new Date();
  const serviceWindowEndsAt = new Date(Math.min(now.getTime(), input.timestamp * 1000) + 86_400_000);
  await prisma.whatsAppInbox.createMany({ data: [{
    id: receiptId(input.bookingId), phoneKey: hash(input.phone), phone: input.phone,
    payload: { kind: "payment_receipt", bookingId: input.bookingId, userId: input.userId, testMode: input.testMode },
    status: "AWAITING_PAYMENT", serviceWindowEndsAt, nextAttemptAt: now, createdAt: now,
  }], skipDuplicates: true });
}

/** Recheck ownership/link/payment immediately before every outbound attempt. */
export async function canSendWhatsAppReceipt(row: { payload: unknown; phone: string | null }) {
  const accountReply = row.payload as { kind?: string; userId?: unknown } | null;
  if (accountReply?.kind === "account_reply") {
    if (!row.phone || typeof accountReply.userId !== "string") return false;
    const thread = await prisma.whatsAppThread.findUnique({ where: { phone: row.phone } });
    return linkedUserId(thread) === accountReply.userId;
  }
  const receipt = payloadOf(row.payload);
  if (!receipt) return true; // Ordinary customer-initiated replies.
  if (!row.phone) return false;
  const [thread, booking] = await Promise.all([
    prisma.whatsAppThread.findUnique({ where: { phone: row.phone } }),
    prisma.booking.findUnique({ where: { id: receipt.bookingId } }),
  ]);
  return linkedUserId(thread) === receipt.userId && booking?.userId === receipt.userId &&
    booking.paymentStatus === "PAID" && booking.status !== "CANCELLED";
}

/** PAID comes only from provider verification. A customer saying PAID isn't proof. */
export async function activateWhatsAppReceipt(bookingId: string) {
  const row = await prisma.whatsAppInbox.findUnique({ where: { id: receiptId(bookingId) } });
  const receipt = payloadOf(row?.payload);
  if (!row || !receipt || row.status !== "AWAITING_PAYMENT") return false;
  if (row.serviceWindowEndsAt <= new Date()) return false;
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || !["PAID", "REFUNDED"].includes(booking.paymentStatus)) return false;
  if (!(await canSendWhatsAppReceipt(row))) {
    await prisma.whatsAppInbox.updateMany({ where: { id: row.id, status: "AWAITING_PAYMENT" }, data: { status: "SUPPRESSED", phone: null, payload: Prisma.DbNull, completedAt: new Date(), lastError: "receipt_identity_or_payment_changed" } });
    return false;
  }
  const amount = booking.totalCents ?? Math.round(booking.total * 100);
  const reply = `${receipt.testMode ? "Test payment confirmed — no real money was taken." : `Payment confirmed. Order total: ${formatZar(amount / 100)}.`}\nOrder ${bookingId}. Follow merchant preparation and your order here: ${appUrl()}/track/${encodeURIComponent(bookingId)}`;
  const result = await prisma.whatsAppInbox.updateMany({ where: { id: row.id, status: "AWAITING_PAYMENT" }, data: { status: "READY", reply, nextAttemptAt: new Date() } });
  return result.count === 1;
}

/** Recover a paid-but-not-activated receipt without blocking newer chat turns. */
export async function recoverWhatsAppReceipts() {
  // Addresses and signed account quotes have no purpose in an inactive chat after a day.
  await prisma.$executeRaw`
    UPDATE "WhatsAppThread" SET "flow" = "flow" - 'checkout'
    WHERE "flowAt" <= NOW() - INTERVAL '24 hours'
      AND "flow"->>'kind' = 'noah' AND "flow" ? 'checkout'
  `;
  await prisma.whatsAppInbox.updateMany({ where: { status: "AWAITING_PAYMENT", serviceWindowEndsAt: { lte: new Date() } },
    data: { status: "EXPIRED", phone: null, payload: Prisma.DbNull, completedAt: new Date(), lastError: "service_window_expired" } });
  const rows = await prisma.$queryRaw<Array<{ bookingId: string }>>`
    SELECT b."id" AS "bookingId" FROM "WhatsAppInbox" m
    JOIN "Booking" b ON b."id" = (m."payload"->>'bookingId')
    WHERE m."status" = 'AWAITING_PAYMENT' AND b."paymentStatus" = 'PAID'
      AND m."serviceWindowEndsAt" > NOW()
    ORDER BY m."sequence" LIMIT 20
  `;
  let activated = 0;
  for (const row of rows) if (await activateWhatsAppReceipt(row.bookingId)) activated++;
  return activated;
}
