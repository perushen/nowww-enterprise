import { prisma } from "@/lib/prisma";
import {
  acknowledgementSeconds,
  canTransition,
  caseView,
  controlRoomEnabled,
  eligibility,
  feeFor,
  isOpen,
  isService,
  isUrgency,
  newReference,
  organisationsCovering,
  queueView,
  quote,
  type CaseActor,
  type CaseStatus,
  type ControlRoomService,
} from "@/lib/control-room";
import { haversineKm } from "@/lib/ride/geo";
import { placeMaskedCall } from "@/lib/voice/masked-call";

/**
 * Control Room cases, against the database.
 *
 * The rules are in lib/control-room.ts; this file loads rows, applies them,
 * and writes one SafetyCaseEvent for everything that happens, including every
 * time a responder reads a customer's location.
 */

export class ControlRoomError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const OFFICIAL = "If anyone is in danger right now, call 10111 (police) or 10177 (ambulance).";

async function approvedOrganisations() {
  return prisma.responderOrg.findMany({ where: { approvalStatus: "APPROVED" } });
}

function point(lat: unknown, lng: unknown) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
    throw new ControlRoomError(`We need your location to find responders. ${OFFICIAL}`);
  }
  return { lat: la, lng: ln };
}

async function eligibleUser(userId: string | null) {
  const user = userId
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, idVerifiedAt: true, safetyTermsAcceptedAt: true },
      })
    : null;
  const verdict = eligibility({ enabled: controlRoomEnabled(), user });
  if (!verdict.ok) throw new ControlRoomError(verdict.message, verdict.reason === "signed_out" ? 401 : 403);
  return user!;
}

/** What asking would cost here, before anything is created. */
export async function quoteFor(userId: string | null, input: { service: unknown; lat: unknown; lng: unknown }) {
  await eligibleUser(userId);
  if (!isService(input.service)) throw new ControlRoomError("Choose the kind of help you need.");
  const at = point(input.lat, input.lng);
  const covering = organisationsCovering(await approvedOrganisations(), input.service, at);
  const price = quote(covering, input.service);
  if (!price) {
    return {
      available: false as const,
      message: `No Control Room responder covers this place for this kind of help yet. ${OFFICIAL}`,
    };
  }
  return { available: true as const, ...price };
}

/**
 * Ask for help.
 *
 * The customer names the fee they agreed to. If it no longer matches what
 * asking costs now -- an organisation changed its fee, or a new one started
 * covering the area -- nothing is created and they are shown the new price,
 * because a request for help must never carry a price the customer did not see.
 */
export async function requestHelp(userId: string | null, input: Record<string, unknown>) {
  const user = await eligibleUser(userId);
  if (!isService(input.service)) throw new ControlRoomError("Choose the kind of help you need.");
  if (!isUrgency(input.urgency)) throw new ControlRoomError("Say how urgent this is.");
  const at = point(input.lat, input.lng);

  const open = await prisma.safetyCase.findFirst({
    where: { userId: user.id, status: { in: ["SUBMITTED", "ACCEPTED", "EN_ROUTE", "ARRIVED"] } },
    select: { id: true, reference: true },
  });
  if (open) throw new ControlRoomError(`You already have an open request, ${open.reference}. ${OFFICIAL}`, 409);

  const covering = organisationsCovering(await approvedOrganisations(), input.service, at);
  const price = quote(covering, input.service);
  if (!price) throw new ControlRoomError(`No Control Room responder covers this place for this kind of help yet. ${OFFICIAL}`, 409);
  if (Number(input.agreedFeeCents) !== price.maxFeeCents) {
    throw new ControlRoomError("The fee has changed since you reviewed it. Check the new amount before asking.", 409);
  }

  const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) || null : null;
  const place = typeof input.place === "string" ? input.place.trim().slice(0, 200) || null : null;
  const accuracy = Number(input.accuracyM);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.safetyCase.create({
          data: {
            reference: newReference(),
            userId: user.id,
            service: input.service as string,
            urgency: input.urgency as string,
            lat: at.lat,
            lng: at.lng,
            accuracyM: Number.isFinite(accuracy) && accuracy > 0 ? accuracy : null,
            place,
            description,
            safeToTalk: input.safeToTalk !== false,
            feeCents: price.maxFeeCents,
          },
        });
        await tx.safetyCaseEvent.create({
          data: {
            caseId: created.id, event: "submitted", actorType: "CUSTOMER", actorId: user.id,
            nextState: "SUBMITTED",
            metadata: { responders: price.responders, agreedFeeCents: price.maxFeeCents },
          },
        });
        return created;
      });
    } catch (err) {
      // A reference collision is the only retryable failure; anything else is real.
      if ((err as { code?: string }).code !== "P2002" || attempt === 2) throw err;
    }
  }
  throw new ControlRoomError("We could not create the request. Try again.", 500);
}

/** A customer's own case, as they are allowed to see it. */
export async function customerCase(userId: string, caseId: string) {
  const c = await prisma.safetyCase.findFirst({
    where: { id: caseId, userId },
    include: { org: { select: { name: true } } },
  });
  // 404 for someone else's case: confirming it exists is itself a disclosure.
  if (!c) throw new ControlRoomError("Request not found.", 404);
  const view = caseView(c);
  return {
    id: c.id,
    reference: c.reference,
    service: c.service,
    urgency: c.urgency,
    status: c.status,
    state: view.state,
    line: view.line,
    officialFirst: view.officialFirst,
    responder: c.org?.name ?? null,
    // Someone to call exists only once a responder has accepted.
    canCall: Boolean(c.acceptedById) && ["ACCEPTED", "EN_ROUTE", "ARRIVED"].includes(c.status),
    feeCents: c.feeCents,
    place: c.place,
    safeToTalk: c.safeToTalk,
    submittedAt: c.submittedAt,
    acceptedAt: c.acceptedAt,
    enRouteAt: c.enRouteAt,
    arrivedAt: c.arrivedAt,
    closedAt: c.closedAt,
    acknowledgementSeconds: acknowledgementSeconds(),
  };
}

/** The customer's open case, if any, so the home screen can lead with it. */
export async function openCaseFor(userId: string) {
  const c = await prisma.safetyCase.findFirst({
    where: { userId, status: { in: ["SUBMITTED", "ACCEPTED", "EN_ROUTE", "ARRIVED"] } },
    orderBy: { submittedAt: "desc" },
    select: { id: true },
  });
  return c ? customerCase(userId, c.id) : null;
}

async function move(caseId: string, from: CaseStatus[], to: CaseStatus, actor: CaseActor, actorId: string | null, extra: Record<string, unknown> = {}, metadata?: object) {
  const current = await prisma.safetyCase.findUnique({ where: { id: caseId }, select: { status: true } });
  if (!current) throw new ControlRoomError("Request not found.", 404);
  if (!from.includes(current.status as CaseStatus) || !canTransition(current.status, to, actor)) {
    throw new ControlRoomError("That can't be done at this stage of the request.", 409);
  }
  const stamp = to === "EN_ROUTE" ? { enRouteAt: new Date() } : to === "ARRIVED" ? { arrivedAt: new Date() }
    : to === "CLOSED" || to === "CANCELLED" ? { closedAt: new Date() } : {};
  // Conditional on the state read above, so two people acting at once cannot
  // both succeed: the second finds the row already moved and is refused.
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.safetyCase.updateMany({
      where: { id: caseId, status: current.status },
      data: { status: to, ...stamp, ...extra },
    });
    if (result.count !== 1) return 0;
    await tx.safetyCaseEvent.create({
      data: {
        caseId, event: to.toLowerCase(), actorType: actor, actorId,
        previousState: current.status, nextState: to, ...(metadata ? { metadata } : {}),
      },
    });
    return 1;
  });
  if (!updated) throw new ControlRoomError("Someone else changed this request just now. Refresh and try again.", 409);
}

export async function cancelByCustomer(userId: string, caseId: string) {
  const c = await prisma.safetyCase.findFirst({ where: { id: caseId, userId }, select: { id: true } });
  if (!c) throw new ControlRoomError("Request not found.", 404);
  await move(caseId, ["SUBMITTED", "ACCEPTED", "EN_ROUTE"], "CANCELLED", "CUSTOMER", userId, { closeReason: "Cancelled by the customer" });
}

// ---- responders ---------------------------------------------------------

/** The organisation a signed-in person answers for, or null. Only an active member of an approved organisation counts. */
export async function responderFor(userId: string) {
  const member = await prisma.responderMember.findUnique({ where: { userId }, include: { org: true } });
  if (!member || !member.active || member.org.approvalStatus !== "APPROVED") return null;
  return member;
}

async function requireResponder(userId: string) {
  const member = await responderFor(userId);
  if (!member) throw new ControlRoomError("This account does not answer for an approved responder organisation.", 403);
  return member;
}

/** Open cases this organisation could take, and the ones it already has. */
export async function responderQueue(userId: string) {
  const member = await requireResponder(userId);
  const org = member.org;
  const waiting = await prisma.safetyCase.findMany({
    where: { status: "SUBMITTED", orgId: null, service: { in: org.services } },
    orderBy: { submittedAt: "asc" },
    take: 100,
  });
  const reachable = waiting.filter((c) =>
    isService(c.service) &&
    feeFor(org, c.service) !== null &&
    feeFor(org, c.service)! <= c.feeCents &&
    haversineKm({ lat: org.centreLat, lng: org.centreLng }, { lat: c.lat, lng: c.lng }) <= org.radiusKm,
  );
  const mine = await prisma.safetyCase.findMany({
    where: { orgId: org.id, status: { in: ["ACCEPTED", "EN_ROUTE", "ARRIVED"] } },
    orderBy: { acceptedAt: "asc" },
    select: { id: true, reference: true, service: true, urgency: true, status: true, acceptedAt: true, place: true },
  });
  return {
    organisation: { id: org.id, name: org.name, services: org.services, regionLabel: org.regionLabel },
    waiting: reachable.map((c) => queueView(c, org)),
    mine,
  };
}

/**
 * Take a case. The first organisation to accept gets it.
 *
 * Checked again here rather than trusted from the queue: the case must still
 * be waiting, must be for a service this organisation provides, inside its
 * area, at a fee no higher than the customer agreed.
 */
export async function acceptCase(userId: string, caseId: string) {
  const member = await requireResponder(userId);
  const org = member.org;
  const c = await prisma.safetyCase.findUnique({ where: { id: caseId } });
  if (!c) throw new ControlRoomError("Request not found.", 404);
  const service = c.service as ControlRoomService;
  const fee = isService(c.service) ? feeFor(org, service) : null;
  const covers =
    org.services.includes(c.service) &&
    fee !== null && fee <= c.feeCents &&
    haversineKm({ lat: org.centreLat, lng: org.centreLng }, { lat: c.lat, lng: c.lng }) <= org.radiusKm;
  if (!covers) throw new ControlRoomError("Your organisation does not cover this request.", 403);
  if (c.status !== "SUBMITTED" || c.orgId) throw new ControlRoomError("Another responder has already accepted this request.", 409);

  const taken = await prisma.$transaction(async (tx) => {
    const result = await tx.safetyCase.updateMany({
      where: { id: caseId, status: "SUBMITTED", orgId: null },
      data: { status: "ACCEPTED", orgId: org.id, acceptedById: userId, acceptedAt: new Date() },
    });
    if (result.count !== 1) return false;
    await tx.safetyCaseEvent.create({
      data: {
        caseId, event: "accepted", actorType: "RESPONDER", actorId: userId,
        previousState: "SUBMITTED", nextState: "ACCEPTED",
        metadata: { orgId: org.id, feeCents: fee },
      },
    });
    return true;
  });
  if (!taken) throw new ControlRoomError("Another responder has already accepted this request.", 409);
}

async function ownCase(userId: string, caseId: string) {
  const member = await requireResponder(userId);
  const c = await prisma.safetyCase.findFirst({
    where: { id: caseId, orgId: member.orgId },
    include: { user: { select: { name: true } } },
  });
  if (!c) throw new ControlRoomError("Request not found.", 404);
  return { member, c };
}

/**
 * The full case, for the organisation that accepted it: the exact location,
 * the description and the customer's first name. Every read is written to the
 * timeline, because a location is the most dangerous thing this system holds.
 */
export async function responderCase(userId: string, caseId: string) {
  const { c } = await ownCase(userId, caseId);
  const open = isOpen(c.status);
  if (open) {
    await prisma.safetyCaseEvent.create({
      data: { caseId, event: "location_viewed", actorType: "RESPONDER", actorId: userId },
    });
  }
  return {
    id: c.id,
    reference: c.reference,
    service: c.service,
    urgency: c.urgency,
    status: c.status,
    firstName: c.user.name.split(/\s+/)[0] ?? "",
    // Only while the case is open. A closed case keeps its history, not a map.
    location: open ? { lat: c.lat, lng: c.lng, accuracyM: c.accuracyM, place: c.place } : null,
    description: c.description,
    safeToTalk: c.safeToTalk,
    // Never offered when the customer said it is not safe to talk: a phone
    // ringing can be the thing that gives somebody away.
    canCall: open && c.safeToTalk,
    submittedAt: c.submittedAt,
    acceptedAt: c.acceptedAt,
    enRouteAt: c.enRouteAt,
    arrivedAt: c.arrivedAt,
  };
}

export async function advanceByResponder(userId: string, caseId: string, to: unknown, reason?: unknown) {
  await ownCase(userId, caseId);
  if (to === "EN_ROUTE") return move(caseId, ["ACCEPTED"], "EN_ROUTE", "RESPONDER", userId);
  if (to === "ARRIVED") return move(caseId, ["ACCEPTED", "EN_ROUTE"], "ARRIVED", "RESPONDER", userId);
  if (to === "CLOSED") {
    const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
    if (why.length < 3) throw new ControlRoomError("Say briefly how this was resolved before closing it.");
    return move(caseId, ["ACCEPTED", "EN_ROUTE", "ARRIVED"], "CLOSED", "RESPONDER", userId, { closeReason: why }, { reason: why });
  }
  throw new ControlRoomError("Unknown status.");
}

// ---- calling ------------------------------------------------------------

async function recordCall(caseId: string, actorType: CaseActor, actorId: string, placed: boolean) {
  // Who pressed Call and whether it was placed. Never either number.
  await prisma.safetyCaseEvent.create({
    data: { caseId, event: "call_requested", actorType, actorId, metadata: { placed } },
  });
}

function callResult(verdict: { ok: boolean; retryable: boolean; detail?: string }) {
  if (verdict.ok) return { placed: true, message: "Your phone will ring from a NOWWW number. Answer it to be connected." };
  throw new ControlRoomError(`${verdict.detail ?? "The call could not be placed."} ${OFFICIAL}`, verdict.retryable ? 503 : 502);
}

/** The customer calls the responder who accepted, through the masked line. */
export async function customerCallsResponder(userId: string, caseId: string) {
  const c = await prisma.safetyCase.findFirst({
    where: { id: caseId, userId },
    select: { id: true, status: true, acceptedById: true, user: { select: { phone: true } } },
  });
  if (!c) throw new ControlRoomError("Request not found.", 404);
  if (!c.acceptedById || !["ACCEPTED", "EN_ROUTE", "ARRIVED"].includes(c.status)) {
    throw new ControlRoomError(`There is nobody to call until a responder accepts. ${OFFICIAL}`, 409);
  }
  const responder = await prisma.user.findUnique({ where: { id: c.acceptedById }, select: { phone: true } });
  if (!responder) throw new ControlRoomError(`The responder can't be reached by phone. ${OFFICIAL}`, 409);
  const verdict = await placeMaskedCall({
    caller: c.user.phone, callee: responder.phone,
    announce: "Connecting you to your NOWWW Control Room responder.",
  });
  await recordCall(caseId, "CUSTOMER", userId, verdict.ok);
  return callResult(verdict);
}

/** The responder calls the customer, unless the customer said it is not safe to talk. */
export async function responderCallsCustomer(userId: string, caseId: string) {
  const { c } = await ownCase(userId, caseId);
  if (!isOpen(c.status)) throw new ControlRoomError("This request is finished.", 409);
  if (!c.safeToTalk) {
    throw new ControlRoomError("The customer said it is not safe to talk. Do not call them.", 409);
  }
  const [customer, responder] = await Promise.all([
    prisma.user.findUnique({ where: { id: c.userId }, select: { phone: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { phone: true } }),
  ]);
  if (!customer || !responder) throw new ControlRoomError("A phone number on this request is missing.", 409);
  const verdict = await placeMaskedCall({
    caller: responder.phone, callee: customer.phone,
    announce: `Connecting you to the customer on request ${c.reference}.`,
  });
  await recordCall(caseId, "RESPONDER", userId, verdict.ok);
  if (verdict.ok) return { placed: true, message: "Your phone will ring from a NOWWW number. Answer it to be connected." };
  throw new ControlRoomError(verdict.detail ?? "The call could not be placed.", verdict.retryable ? 503 : 502);
}
