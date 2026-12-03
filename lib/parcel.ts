import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { only, requireString, ValidationError } from "@/lib/validate";
import { redactContactDetails } from "@/lib/chat";
import { newReference } from "@/lib/support";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification, notifyOperators, scheduleNotificationDelivery } from "@/lib/notifications";

export const PARCEL_SIZES = ["small", "medium", "large"] as const;
export type ParcelSize = typeof PARCEL_SIZES[number];
export type ParcelPolicy = { enabled: boolean; supportedSizes: ParcelSize[]; version: string; servicePolicy: string };
export type ParcelDetails = {
  version: 1;
  senderName: string;
  recipientName: string;
  pickupInstructions: string;
  dropoffInstructions: string;
  description: string;
  size: ParcelSize;
  handlingInstructions: string;
  contactDisclosureConsent: boolean;
  contacts?: { sender?: string; recipient?: string };
  policyVersion: string;
  policyAccepted: true;
};

/** Size labels imply no weight, dimensions or legal approval. The service's
 * actual rules must be configured and accepted before a parcel can be quoted. */
export function parcelPolicy(): ParcelPolicy {
  const sizes = [...new Set((process.env.NOWWW_PARCEL_SUPPORTED_SIZES ?? "").split(",").map(value => value.trim()).filter(Boolean))];
  const supportedSizes = sizes.filter((value): value is ParcelSize => PARCEL_SIZES.includes(value as ParcelSize));
  const version = process.env.NOWWW_PARCEL_POLICY_VERSION?.trim() ?? "";
  const servicePolicy = process.env.NOWWW_PARCEL_SERVICE_POLICY?.trim() ?? "";
  return {
    enabled: process.env.NOWWW_PARCEL_ENABLED === "true" && supportedSizes.length > 0 && supportedSizes.length === sizes.length && version.length > 0 && version.length <= 100 && servicePolicy.length > 0 && servicePolicy.length <= 4000,
    supportedSizes, version, servicePolicy,
  };
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ValidationError(`${label} must be a JSON object.`);
  return value as Record<string, unknown>;
}

function privateText(body: Record<string, unknown>, key: string, label: string, max: number) {
  const value = requireString(body, key, { min: 1, max, label });
  if (redactContactDetails(value).redacted) throw new ValidationError(`${label} cannot contain phone numbers, email addresses or links. Use the optional contact fields with consent.`);
  return value;
}

function normalizeParcel(input: unknown): ParcelDetails {
  const body = object(input, "Parcel details");
  only(body, ["version", "senderName", "recipientName", "pickupInstructions", "dropoffInstructions", "description", "size", "handlingInstructions", "contactDisclosureConsent", "contacts", "policyVersion", "policyAccepted"]);
  if (body.version !== undefined && body.version !== 1) throw new ValidationError("Unsupported parcel details version.");
  if (body.policyAccepted !== true) throw new ValidationError("Review and accept the parcel service policy first.");
  if (typeof body.contactDisclosureConsent !== "boolean") throw new ValidationError("Choose whether you consent to sharing parcel contacts with the assigned General.");
  if (!PARCEL_SIZES.includes(body.size as ParcelSize)) throw new ValidationError("Choose a supported parcel size.");
  let contacts: ParcelDetails["contacts"];
  if (body.contacts !== undefined) {
    const supplied = object(body.contacts, "Parcel contacts"); only(supplied, ["sender", "recipient"]);
    if (Object.keys(supplied).length && body.contactDisclosureConsent !== true) throw new ValidationError("Explicit consent is required before parcel contacts can be shared.");
    const parsed: NonNullable<ParcelDetails["contacts"]> = {};
    for (const key of ["sender", "recipient"] as const) if (supplied[key] !== undefined) {
      const phone = requireString(supplied, key, { max: 16, label: `${key === "sender" ? "Sender" : "Recipient"} phone` });
      if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new ValidationError("Use a phone number with its international country code, starting with +.");
      parsed[key] = phone;
    }
    if (Object.keys(parsed).length) contacts = parsed;
  }
  return {
    version: 1,
    senderName: privateText(body, "senderName", "Sender name", 100),
    recipientName: privateText(body, "recipientName", "Recipient name", 100),
    pickupInstructions: privateText(body, "pickupInstructions", "Pickup instructions", 500),
    dropoffInstructions: privateText(body, "dropoffInstructions", "Drop-off instructions", 500),
    description: privateText(body, "description", "Parcel description", 500),
    size: body.size as ParcelSize,
    handlingInstructions: privateText(body, "handlingInstructions", "Handling instructions", 500),
    contactDisclosureConsent: body.contactDisclosureConsent,
    ...(contacts ? { contacts } : {}),
    policyVersion: requireString(body, "policyVersion", { max: 100, label: "Parcel policy version" }),
    policyAccepted: true,
  };
}

/** Invoke before routing/provider work, and again when confirming signed facts. */
export function validateParcelDetails(input: unknown, policy = parcelPolicy()): ParcelDetails {
  if (!policy.enabled) throw new ValidationError("Parcel delivery is not available until its service policy and supported sizes are configured.");
  const details = normalizeParcel(input);
  if (!policy.supportedSizes.includes(details.size)) throw new ValidationError("This parcel size is not supported by the current service policy.");
  if (details.policyVersion !== policy.version) throw new ValidationError("Parcel service policy changed. Review it and request a new quote.");
  return details;
}

/** Existing trips keep their signed details when new quoting is disabled. */
export function readParcelDetails(value: unknown): ParcelDetails | null {
  try { return normalizeParcel(value); } catch { return null; }
}

export function projectParcel(value: unknown, audience: "owner" | "assigned-driver" | "operator"): ParcelDetails | null;
export function projectParcel(value: unknown, audience: "feed"): { size: ParcelSize } | null;
export function projectParcel(value: unknown, audience: "owner" | "assigned-driver" | "operator" | "feed"): ParcelDetails | { size: ParcelSize } | null;
export function projectParcel(value: unknown, audience: "owner" | "assigned-driver" | "operator" | "feed"): ParcelDetails | { size: ParcelSize } | null {
  const details = readParcelDetails(value);
  if (!details) return null;
  if (audience === "feed") return { size: details.size };
  if (audience === "owner" || audience === "operator") return details;
  const { contacts, ...instructions } = details;
  return { ...instructions, ...(details.contactDisclosureConsent && contacts ? { contacts } : {}) };
}

export const PARCEL_ISSUES = ["FAILED_COLLECTION", "RECIPIENT_UNAVAILABLE", "RETURN_REQUESTED"] as const;
export type ParcelIssue = typeof PARCEL_ISSUES[number];
const ISSUE_SUBJECT: Record<ParcelIssue, string> = {
  FAILED_COLLECTION: "Parcel collection could not be completed",
  RECIPIENT_UNAVAILABLE: "Parcel recipient unavailable",
  RETURN_REQUESTED: "Parcel return requested — operator follow-up needed",
};
export class ParcelIssueError extends Error {
  constructor(message: string, public status: number) { super(message); this.name = "ParcelIssueError"; }
}
export function validateParcelIssue(input: unknown) {
  const body = object(input, "Parcel issue"); only(body, ["issue", "reason", "clientIssueId"]);
  if (!PARCEL_ISSUES.includes(body.issue as ParcelIssue)) throw new ValidationError("Choose failed collection, recipient unavailable or return requested.");
  const clientIssueId = requireString(body, "clientIssueId", { max: 36, label: "Issue retry key" });
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(clientIssueId)) throw new ValidationError("Invalid issue retry key.");
  return { issue: body.issue as ParcelIssue, reason: requireString(body, "reason", { min: 10, max: 2000, label: "What happened" }), clientIssueId: clientIssueId.toLowerCase() };
}

function issueStage(booking: { status: string; pickupVerified: boolean; otpVerified: boolean }, issue: ParcelIssue) {
  if (issue === "FAILED_COLLECTION") return booking.status === "ASSIGNED" && !booking.pickupVerified;
  if (issue === "RECIPIENT_UNAVAILABLE") return booking.status === "ARRIVED" && booking.pickupVerified && !booking.otpVerified;
  return ["IN_PROGRESS", "ARRIVED"].includes(booking.status) && booking.pickupVerified && !booking.otpVerified;
}

/** Reporting changes no fulfillment milestone. A real return needs the
 * operator's next steps and cannot be invented by this support action. */
export async function reportParcelIssue(bookingId: string, userId: string, input: unknown) {
  const details = validateParcelIssue(input);
  const caseId = `parcel_issue_${createHash("sha256").update(JSON.stringify([bookingId, userId, details.clientIssueId])).digest("hex")}`;
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { driver: { select: { userId: true } } } });
    if (!booking || (booking.userId !== userId && booking.driver?.userId !== userId)) throw new ParcelIssueError("Booking not found", 404);
    const metadata = booking.aiAgentLog && typeof booking.aiAgentLog === "object" && !Array.isArray(booking.aiAgentLog) ? booking.aiAgentLog as Record<string, Prisma.JsonValue> : {};
    if (booking.type !== "DELIVERY" || metadata.source !== "transport" || !readParcelDetails(metadata.parcel)) throw new ParcelIssueError("Parcel details are unavailable. Open a support case for this booking.", 409);
    const existing = await tx.supportCase.findUnique({ where: { id: caseId }, include: { messages: { where: { id: `${caseId}:report` }, take: 1 } } });
    if (existing) {
      if (existing.subject !== ISSUE_SUBJECT[details.issue] || existing.messages[0]?.body !== details.reason) throw new ParcelIssueError("This retry key belongs to a different issue", 409);
      return { case: { id: existing.id, reference: existing.reference, status: existing.status, severity: existing.severity, category: existing.category, createdAt: existing.createdAt }, replayed: true };
    }
    if (booking.paymentStatus !== "PAID" || !issueStage(booking, details.issue)) throw new ParcelIssueError("This issue does not match the parcel's current stage. Open support if you need other help.", 409);
    const actorType = booking.userId === userId ? "CUSTOMER" : "DRIVER";
    const created = await tx.supportCase.create({ data: {
      id: caseId, reference: newReference(), bookingId, raisedById: userId, raisedAs: actorType,
      category: "DELIVERY_ISSUE", severity: "HIGH", subject: ISSUE_SUBJECT[details.issue],
      messages: { create: { id: `${caseId}:report`, authorId: userId, authorType: actorType, body: details.reason } },
    }, select: { id: true, reference: true, status: true, severity: true, category: true, createdAt: true } });
    await tx.booking.update({ where: { id: bookingId }, data: {
      aiAgentLog: { ...metadata, parcelIssue: { caseId, issue: details.issue, status: "AWAITING_OPERATOR", raisedAt: created.createdAt.toISOString() } } as Prisma.InputJsonValue,
    } });
    await recordBookingEvent({ bookingId, event: "SUPPORT_OPENED", actorType, actorId: userId,
      metadata: { parcelIssue: details.issue, caseId, reference: created.reference, bookingStatus: booking.status, requiredAction: "OPERATOR_FOLLOW_UP" },
    }, tx);
    await notifyOperators({ title: "Parcel issue needs follow-up", body: "Review the parcel issue in the support desk. No return or handover was recorded by this report.", type: "PARCEL_ISSUE", idempotencyKey: caseId,
      data: { bookingId, caseId, href: `/admin/support?case=${caseId}` },
    }, tx);
    const recipients = new Set([userId, booking.userId]);
    for (const recipient of recipients) await createNotification({ userId: recipient, title: "Parcel issue reported", body: "An operator will follow up. This report has not marked the parcel collected, returned or delivered.", type: "PARCEL_ISSUE", idempotencyKey: caseId,
      data: { bookingId, caseId, href: recipient === userId ? "/support" : `/track/${bookingId}` },
    }, tx);
    return { case: created, replayed: false };
  });
  if (!result.replayed) scheduleNotificationDelivery();
  return { ...result, notice: "An operator will follow up in Support. This report does not mark the parcel collected, returned or delivered." };
}
