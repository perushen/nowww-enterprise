import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { ActorType, SupportCategory, SupportSeverity, Prisma } from "@prisma/client";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification } from "@/lib/notifications";

/**
 * Support cases.
 *
 * The audit trail catches what the system can see. This catches what it cannot:
 * a rude driver, a wrong item, a parcel left in the rain, someone who feels
 * unsafe.
 */

export const CATEGORIES = [
  "NO_DRIVER", "MERCHANT_ISSUE", "DELIVERY_ISSUE", "PAYMENT_ISSUE", "REFUND",
  "SAFETY", "LOST_ITEM", "INCORRECT_ORDER", "APP_PROBLEM", "OTHER",
] as const;

export { SAFETY_NOTICE } from "@/lib/safety-notice";

/**
 * Severity the platform assigns, not the reporter.
 *
 * Letting someone pick their own priority means every case is urgent. The one
 * exception is safety, which is always critical regardless of how calmly it was
 * written.
 */
export function severityFor(category: SupportCategory): SupportSeverity {
  switch (category) {
    case "SAFETY":
      return "CRITICAL";
    case "PAYMENT_ISSUE":
    case "REFUND":
    case "NO_DRIVER":
      return "HIGH";
    case "APP_PROBLEM":
      return "LOW";
    default:
      return "NORMAL";
  }
}

/**
 * A reference someone can read down a phone line.
 *
 * No vowels, so it cannot spell anything unfortunate, and no 0/O or 1/I, which
 * are the characters people get wrong when reading aloud.
 */
const ALPHABET = "23456789BCDFGHJKLMNPQRSTVWXYZ";

export function newReference() {
  let body = "";
  for (let i = 0; i < 6; i++) body += ALPHABET[randomInt(0, ALPHABET.length)];
  return `NW-${body}`;
}

/** The hat this person was wearing, for the booking they are complaining about. */
export async function actorRoleForBooking(userId: string, role: string, bookingId?: string | null): Promise<ActorType> {
  if (role === "ADMIN") return "OPERATOR";
  if (!bookingId) {
    return role === "VENDOR" ? "MERCHANT" : role === "DRIVER" ? "DRIVER" : "CUSTOMER";
  }
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { userId: true, vendor: { select: { userId: true } }, driver: { select: { userId: true } } },
  });
  if (!booking) return "CUSTOMER";
  if (booking.userId === userId) return "CUSTOMER";
  if (booking.vendor?.userId === userId) return "MERCHANT";
  if (booking.driver?.userId === userId) return "DRIVER";
  return "CUSTOMER";
}

/**
 * Whether this person is entitled to raise a case against this booking.
 *
 * Anyone can report a problem with their own order, the order they are
 * fulfilling, or the job they are driving. Nobody can attach a complaint to a
 * stranger's booking, which would otherwise expose that it exists.
 */
export async function mayRaiseAgainst(userId: string, role: string, bookingId: string) {
  if (role === "ADMIN") return true;
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { userId: true, vendor: { select: { userId: true } }, driver: { select: { userId: true } } },
  });
  if (!booking) return false;
  return (
    booking.userId === userId ||
    booking.vendor?.userId === userId ||
    booking.driver?.userId === userId
  );
}

/** Create a case, retrying only on a reference collision. */
export async function openCase(input: {
  raisedById: string;
  raisedAs: ActorType;
  category: SupportCategory;
  subject: string;
  body: string;
  bookingId?: string | null;
  /** Bound to an authenticated, signed action by the server; not a user-chosen case ID. */
  operationId?: string;
}, tx?: Prisma.TransactionClient) {
  const severity = severityFor(input.category);

  if (input.operationId) {
    if (!/^noah_support_[a-f0-9]{64}$/.test(input.operationId)) throw new Error("Invalid support action");
    const select = { id: true, reference: true, severity: true, status: true, category: true, createdAt: true } as const;
    // The unique primary key is the cross-process concurrency arbiter. Case,
    // initial message and booking audit either all commit or all roll back.
    try {
      return await prisma.$transaction(async tx => {
        const created = await tx.supportCase.create({
          data: {
            id: input.operationId, reference: newReference(), raisedById: input.raisedById,
            raisedAs: input.raisedAs, bookingId: input.bookingId ?? null,
            category: input.category, severity, subject: input.subject,
            messages: { create: { authorId: input.raisedById, authorType: input.raisedAs, body: input.body } },
          }, select,
        });
        if (input.bookingId) await recordBookingEvent({ bookingId: input.bookingId, event: "SUPPORT_OPENED", actorType: input.raisedAs, actorId: input.raisedById, metadata: { reference: created.reference, category: input.category, via: "noah-reviewed-action" } }, tx);
        await createNotification({ userId: input.raisedById, title: "Support report received", body: "Review your report and updates in Support.", type: "SUPPORT_OPENED", data: { href: "/support" }, idempotencyKey: input.operationId }, tx);
        return created;
      });
    } catch (error) {
      if (typeof error !== "object" || error === null || (error as { code?: string }).code !== "P2002") throw error;
      // A repeated confirmation must return the committed receipt, never create
      // a second case. An unrelated reference collision remains a real failure.
      const original = await prisma.supportCase.findFirst({ where: { id: input.operationId, raisedById: input.raisedById }, select });
      if (!original) throw error;
      return original;
    }
  }

  for (let attempt = 0; attempt < (tx ? 1 : 5); attempt++) {
    try {
      return await (tx ?? prisma).supportCase.create({
        data: {
          reference: newReference(),
          bookingId: input.bookingId ?? null,
          raisedById: input.raisedById,
          raisedAs: input.raisedAs,
          category: input.category,
          severity,
          subject: input.subject,
          messages: {
            create: {
              authorId: input.raisedById,
              authorType: input.raisedAs,
              body: input.body,
            },
          },
        },
        select: { id: true, reference: true, severity: true, status: true, category: true, createdAt: true },
      });
    } catch (err) {
      const duplicate = typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
      if (tx || !duplicate || attempt === 4) throw err;
    }
  }
  throw new Error("Could not allocate a case reference");
}
