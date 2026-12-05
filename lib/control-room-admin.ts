import { prisma } from "@/lib/prisma";
import { CONTROL_ROOM_SERVICES, acknowledgementSeconds, canTransition, isOpen, isService } from "@/lib/control-room";
import { ControlRoomError } from "@/lib/control-room-cases";
import { CUSTOMER_ID_CHECKLIST } from "@/lib/onboarding";

/**
 * What an operator does to run Control Room: onboard responder organisations
 * region by region, give their staff access, and confirm customers' identity.
 *
 * Validation lives here rather than in the route so the same rules hold for
 * any screen that later calls it.
 */

type OrgInput = {
  name?: unknown; services?: unknown; regionLabel?: unknown;
  centreLat?: unknown; centreLng?: unknown; radiusKm?: unknown;
  fees?: unknown; psiraNumber?: unknown;
};

function text(value: unknown, label: string, max: number, required = true) {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v && required) throw new ControlRoomError(`${label} is required.`);
  if (v.length > max) throw new ControlRoomError(`${label} is too long.`);
  return v || null;
}

function number(value: unknown, label: string, min: number, max: number) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new ControlRoomError(`${label} must be between ${min} and ${max}.`);
  return n;
}

/**
 * Every field an organisation needs before it can be approved.
 *
 * Each service it provides must carry a fee, in whole cents, because a customer
 * is shown the fee before asking and there is nowhere else a true one could
 * come from. A security provider must record its PSIRA registration: private
 * security in South Africa must be registered, and an operator approving one
 * without looking is the failure this makes visible.
 */
export function validOrganisation(input: OrgInput) {
  const name = text(input.name, "Name", 120)!;
  const regionLabel = text(input.regionLabel, "Area name", 120)!;
  const services = Array.isArray(input.services) ? [...new Set(input.services)] : [];
  if (!services.length || !services.every(isService)) {
    throw new ControlRoomError(`Choose the services it provides from: ${Object.keys(CONTROL_ROOM_SERVICES).join(", ")}.`);
  }
  const rawFees = input.fees && typeof input.fees === "object" && !Array.isArray(input.fees) ? input.fees as Record<string, unknown> : {};
  const fees: Record<string, number> = {};
  for (const service of services) {
    const cents = Number(rawFees[service]);
    if (!Number.isInteger(cents) || cents < 0 || cents > 10_000_000) {
      throw new ControlRoomError(`Enter the organisation's fee for ${CONTROL_ROOM_SERVICES[service].label}, in cents, from their own terms.`);
    }
    fees[service] = cents;
  }
  const psiraNumber = text(input.psiraNumber, "PSIRA number", 40, services.includes("SECURITY"));
  return {
    name, regionLabel, services, fees, psiraNumber,
    centreLat: number(input.centreLat, "Latitude", -90, 90),
    centreLng: number(input.centreLng, "Longitude", -180, 180),
    radiusKm: number(input.radiusKm, "Radius in km", 1, 200),
  };
}

export async function createOrganisation(input: OrgInput) {
  const data = validOrganisation(input);
  // Created waiting for approval. Nothing is dispatched to it until an
  // operator approves it as a separate, deliberate step.
  return prisma.responderOrg.create({ data: { ...data, approvalStatus: "SUBMITTED" } });
}

export async function updateOrganisation(orgId: string, input: OrgInput) {
  const data = validOrganisation(input);
  const updated = await prisma.responderOrg.updateMany({ where: { id: orgId }, data });
  if (!updated.count) throw new ControlRoomError("Organisation not found.", 404);
}

const DECISIONS = ["APPROVED", "SUSPENDED", "REJECTED"] as const;

export async function decideOrganisation(orgId: string, decision: unknown, note: unknown) {
  if (!DECISIONS.includes(decision as (typeof DECISIONS)[number])) throw new ControlRoomError("Approve, suspend or reject.");
  const org = await prisma.responderOrg.findUnique({ where: { id: orgId } });
  if (!org) throw new ControlRoomError("Organisation not found.", 404);
  if (decision === "APPROVED") validOrganisation(org); // an incomplete record is not approvable
  const why = text(note, "Note", 300, decision !== "APPROVED");
  await prisma.responderOrg.update({
    where: { id: orgId },
    data: { approvalStatus: decision as (typeof DECISIONS)[number], approvalNote: why },
  });
}

export async function addMember(orgId: string, email: unknown) {
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!address.includes("@")) throw new ControlRoomError("Enter the email address they signed up with.");
  const [org, user] = await Promise.all([
    prisma.responderOrg.findUnique({ where: { id: orgId }, select: { id: true } }),
    prisma.user.findUnique({ where: { email: address }, select: { id: true, role: true, responderMembership: { select: { orgId: true } } } }),
  ]);
  if (!org) throw new ControlRoomError("Organisation not found.", 404);
  if (!user) throw new ControlRoomError("No NOWWW account uses that email. Ask them to sign up first, then add them.", 404);
  if (user.role === "DRIVER" || user.role === "VENDOR") {
    // One account, one kind of work: a General's or a store's account answering
    // safety cases would mix whose queue a case landed in.
    throw new ControlRoomError("That account is a driver or store account. Use a separate account for responder work.", 409);
  }
  if (user.responderMembership && user.responderMembership.orgId !== orgId) {
    throw new ControlRoomError("That account already answers for another organisation.", 409);
  }
  await prisma.responderMember.upsert({
    where: { userId: user.id },
    create: { orgId, userId: user.id },
    update: { active: true },
  });
}

export async function removeMember(orgId: string, userId: unknown) {
  if (typeof userId !== "string") throw new ControlRoomError("Which member?");
  const updated = await prisma.responderMember.updateMany({ where: { orgId, userId }, data: { active: false } });
  if (!updated.count) throw new ControlRoomError("Member not found.", 404);
}

/**
 * Confirm a customer's identity.
 *
 * Only after the operator has actually been issued links to both documents,
 * which is the closest thing this system can observe to "looked at them".
 * Verifying someone whose ID nobody opened is exactly what this refuses.
 */
export async function verifyIdentity(userId: unknown, operatorId: string | null) {
  if (typeof userId !== "string") throw new ControlRoomError("Which customer?");
  const docs = await prisma.onboardingDocument.findMany({
    where: { userId, kind: { in: CUSTOMER_ID_CHECKLIST.map((d) => d.id) } },
    select: { kind: true, reviewedAt: true },
  });
  for (const required of CUSTOMER_ID_CHECKLIST) {
    const uploaded = docs.filter((d) => d.kind === required.id);
    if (!uploaded.length) throw new ControlRoomError(`They have not uploaded: ${required.label}.`, 409);
    if (!uploaded.some((d) => d.reviewedAt)) throw new ControlRoomError(`Open this document before confirming: ${required.label}.`, 409);
  }
  const updated = await prisma.user.updateMany({
    where: { id: userId },
    data: { idVerifiedAt: new Date(), idVerifiedById: operatorId },
  });
  if (!updated.count) throw new ControlRoomError("Customer not found.", 404);
}

export async function revokeIdentity(userId: unknown) {
  if (typeof userId !== "string") throw new ControlRoomError("Which customer?");
  await prisma.user.updateMany({ where: { id: userId }, data: { idVerifiedAt: null, idVerifiedById: null } });
}

/** Everything the operator's Control Room screen shows. */
export async function operatorOverview(now = Date.now()) {
  const [orgs, pending, cases] = await Promise.all([
    prisma.responderOrg.findMany({
      orderBy: [{ approvalStatus: "asc" }, { name: "asc" }],
      include: { members: { include: { user: { select: { id: true, name: true, email: true } } } } },
    }),
    // Customers with both documents uploaded and not yet confirmed.
    prisma.user.findMany({
      where: {
        idVerifiedAt: null,
        AND: CUSTOMER_ID_CHECKLIST.map((d) => ({ documents: { some: { kind: d.id } } })),
      },
      select: { id: true, name: true, email: true, createdAt: true },
      take: 100,
    }),
    prisma.safetyCase.findMany({
      where: { status: { in: ["SUBMITTED", "ACCEPTED", "EN_ROUTE", "ARRIVED"] } },
      orderBy: { submittedAt: "asc" },
      include: { org: { select: { name: true } } },
      take: 200,
    }),
  ]);
  const ack = acknowledgementSeconds();
  return {
    organisations: orgs.map((o) => ({
      id: o.id, name: o.name, services: o.services, regionLabel: o.regionLabel,
      centreLat: o.centreLat, centreLng: o.centreLng, radiusKm: o.radiusKm,
      fees: o.fees, psiraNumber: o.psiraNumber, approvalStatus: o.approvalStatus, approvalNote: o.approvalNote,
      members: o.members.map((m) => ({ userId: m.user.id, name: m.user.name, email: m.user.email, active: m.active })),
    })),
    identityQueue: pending,
    openCases: cases.filter((c) => isOpen(c.status)).map((c) => {
      const waitedSeconds = Math.floor((now - c.submittedAt.getTime()) / 1000);
      return {
        id: c.id, reference: c.reference, service: c.service, urgency: c.urgency, status: c.status,
        place: c.place, responder: c.org?.name ?? null, submittedAt: c.submittedAt, waitedSeconds,
        // The operator's first job: nobody has taken it in time.
        unanswered: c.status === "SUBMITTED" && waitedSeconds >= ack,
      };
    }),
  };
}

/** Operator closes or cancels a stuck case, with a reason, on the timeline. */
export async function operatorEnd(caseId: unknown, to: unknown, reason: unknown, operatorId: string | null) {
  if (typeof caseId !== "string") throw new ControlRoomError("Which case?");
  if (to !== "CLOSED" && to !== "CANCELLED") throw new ControlRoomError("Close or cancel.");
  const why = text(reason, "Reason", 300)!;
  const current = await prisma.safetyCase.findUnique({ where: { id: caseId }, select: { status: true } });
  if (!current) throw new ControlRoomError("Case not found.", 404);
  if (!isOpen(current.status)) throw new ControlRoomError("That case is already finished.", 409);
  if (!canTransition(current.status, to, "OPERATOR")) {
    throw new ControlRoomError("A case the responder has arrived at is closed, not cancelled.", 409);
  }
  await prisma.$transaction(async (tx) => {
    const moved = await tx.safetyCase.updateMany({
      where: { id: caseId, status: current.status },
      data: { status: to, closedAt: new Date(), closeReason: why },
    });
    if (moved.count !== 1) throw new ControlRoomError("Someone else changed this case just now. Refresh and try again.", 409);
    await tx.safetyCaseEvent.create({
      data: {
        caseId, event: to.toLowerCase(), actorType: "OPERATOR", actorId: operatorId,
        previousState: current.status, nextState: to, metadata: { reason: why },
      },
    });
  });
}
