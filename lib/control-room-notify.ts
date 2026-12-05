import { prisma } from "@/lib/prisma";
import { CONTROL_ROOM_SERVICES, URGENCIES, areaOnly, caseView, feeFor, isService, isUrgency } from "@/lib/control-room";
import { haversineKm } from "@/lib/ride/geo";
import { sendWhatsAppReply, sendWhatsAppTemplate, whatsappConfigured } from "@/lib/messaging/whatsapp";
import { linkedUserId } from "@/lib/messaging/whatsapp-link";

/**
 * Telling people on WhatsApp that a Control Room request has moved.
 *
 * Best effort by design: a failed message never fails the action that caused
 * it, because a responder accepting must not be undone by a provider hiccup.
 * Nothing here logs a number, a name or a place.
 */

/** What the customer can reply, at each state, so every update ends with a next step. */
function nextSteps(status: string, canCall: boolean) {
  const steps = [];
  if (canCall) steps.push("Reply CALL to be connected by phone (your number stays private).");
  if (["SUBMITTED", "ACCEPTED", "EN_ROUTE"].includes(status)) steps.push("Reply CANCEL if it's a false alarm.");
  return steps.join(" ");
}

/** The customer's current status, as the WhatsApp message a status change sends. */
export async function caseUpdateText(caseId: string) {
  const c = await prisma.safetyCase.findUnique({ where: { id: caseId }, include: { org: { select: { name: true } } } });
  if (!c) return null;
  const view = caseView(c);
  const canCall = Boolean(c.acceptedById) && ["ACCEPTED", "EN_ROUTE", "ARRIVED"].includes(c.status);
  return {
    userId: c.userId,
    text: [`${c.reference}: ${view.line}`, nextSteps(c.status, canCall)].filter(Boolean).join("\n\n"),
  };
}

/**
 * Message the customer on WhatsApp, if their account is linked there.
 *
 * Sent as a reply, which Meta allows within 24 hours of the customer's last
 * message. A request asked for on WhatsApp is always inside that window; one
 * asked for on the website may not be, and then this quietly does nothing.
 */
export async function notifyCustomerOnWhatsApp(caseId: string) {
  if (!whatsappConfigured()) return { sent: false };
  const update = await caseUpdateText(caseId);
  if (!update) return { sent: false };
  const threads = await prisma.whatsAppThread.findMany({ where: { userId: update.userId }, select: { phone: true, userId: true, linkedAt: true } });
  const thread = threads.find((t) => linkedUserId(t) === update.userId);
  if (!thread) return { sent: false };
  const verdict = await sendWhatsAppReply({ phone: thread.phone, text: update.text });
  return { sent: verdict.ok };
}

/**
 * Alert the staff of every organisation that could take a new request.
 *
 * Uses a message template, because a responder has usually not written to
 * NOWWW in the last day and Meta allows nothing else. The template is named in
 * WHATSAPP_RESPONDER_TEMPLATE and must have four body variables, in order:
 * the kind of help, the urgency, the area, and the reference. Unset, this
 * sends nothing and the dashboard remains the way requests are seen.
 *
 * The area is the suburb, never the address: the alert goes to everyone who
 * could accept, and only the one who does may see more.
 */
export async function alertResponders(caseId: string) {
  const template = process.env.WHATSAPP_RESPONDER_TEMPLATE?.trim();
  if (!template || !whatsappConfigured()) return { alerted: 0 };
  const c = await prisma.safetyCase.findUnique({ where: { id: caseId } });
  if (!c || c.status !== "SUBMITTED" || !isService(c.service)) return { alerted: 0 };
  const service = c.service;
  const orgs = await prisma.responderOrg.findMany({
    where: { approvalStatus: "APPROVED", services: { has: service } },
    include: { members: { where: { active: true }, include: { user: { select: { phone: true } } } } },
  });
  const covering = orgs.filter((o) => {
    const fee = feeFor(o, service);
    return fee !== null && fee <= c.feeCents &&
      haversineKm({ lat: o.centreLat, lng: o.centreLng }, { lat: c.lat, lng: c.lng }) <= o.radiusKm;
  });
  const variables = [
    CONTROL_ROOM_SERVICES[service].label,
    isUrgency(c.urgency) ? URGENCIES[c.urgency] : c.urgency,
    areaOnly(c.place) ?? "your area",
    c.reference,
  ];
  let alerted = 0;
  for (const member of covering.flatMap((o) => o.members)) {
    const verdict = await sendWhatsAppTemplate({
      phone: member.user.phone, template,
      language: process.env.WHATSAPP_RESPONDER_TEMPLATE_LANGUAGE?.trim() || "en",
      variables,
    });
    if (verdict.ok) alerted++;
  }
  return { alerted };
}
