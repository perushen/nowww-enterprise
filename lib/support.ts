import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { ActorType, SupportCategory, SupportSeverity } from "@prisma/client";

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

/**
 * What NOWWW is not.
 *
 * A safety report must never read as though help is being dispatched. The
 * platform can escalate to an operator; it cannot send an ambulance, and saying
 * otherwise could get someone hurt.
 */
export const SAFETY_NOTICE =
  "NOWWW is not an emergency service. If anyone is in immediate danger, call 10111 (police) or 10177 (ambulance) now. This report goes to a NOWWW operator, who may take time to respond.";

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
}) {
  const severity = severityFor(input.category);

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.supportCase.create({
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
      if (!duplicate || attempt === 4) throw err;
    }
  }
  throw new Error("Could not allocate a case reference");
}
