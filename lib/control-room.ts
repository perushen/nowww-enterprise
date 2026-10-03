import { CONTROL_ROOM_TERMS_EFFECTIVE_AT } from "@/lib/control-room-terms";
import { haversineKm, type LatLng } from "@/lib/ride/geo";

/**
 * Control Room: the rules, with no database and no framework.
 *
 * Everything that decides who may ask, who is asked, what a case may become
 * and what the customer is told lives here, so it can be read in one place and
 * tested without a server. The routes only load rows and call these.
 *
 * See docs/CONTROL_ROOM.md for the product this implements, and the directive's
 * §16 for why each rule exists.
 */

// ---- what can be asked for ---------------------------------------------

export const CONTROL_ROOM_SERVICES = {
  POLICE: { label: "Police", detail: "Crime, threat or disturbance" },
  AMBULANCE: { label: "Ambulance", detail: "Someone is hurt or ill" },
  FIRE: { label: "Fire", detail: "Fire or smoke" },
  SECURITY: { label: "Security", detail: "Armed response or a guard" },
  ROADSIDE: { label: "Roadside help", detail: "Breakdown, flat tyre, battery" },
  TOWING: { label: "Towing", detail: "Accident or a car that cannot move" },
  WELFARE: { label: "Welfare check", detail: "Check on someone who is not answering" },
} as const;

export type ControlRoomService = keyof typeof CONTROL_ROOM_SERVICES;

export function isService(value: unknown): value is ControlRoomService {
  return typeof value === "string" && Object.hasOwn(CONTROL_ROOM_SERVICES, value);
}

export const URGENCIES = {
  IMMEDIATE: "Immediate danger",
  URGENT: "Urgent help",
  CONCERN: "Safety concern",
} as const;

export type Urgency = keyof typeof URGENCIES;

export function isUrgency(value: unknown): value is Urgency {
  return typeof value === "string" && Object.hasOwn(URGENCIES, value);
}

// ---- what a case can become --------------------------------------------

/**
 * Stored states. "Nobody has accepted in time" is deliberately NOT one of them:
 * it is read from the clock (see `caseView`), so a responder who accepts late
 * still can, and the customer is told the truth at every moment in between.
 */
export const CASE_STATUSES = ["SUBMITTED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "CLOSED", "CANCELLED"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export type CaseActor = "CUSTOMER" | "RESPONDER" | "OPERATOR" | "SYSTEM";

/**
 * Who may move a case from where to where. Anything not listed is refused.
 *
 * A customer can only cancel. Only a responder moves a case forward, because
 * "accepted", "on the way" and "arrived" are claims about the responder, and
 * the directive forbids showing them unless they are true. An operator can
 * close or cancel anything, which is how a stuck case is ended.
 */
const TRANSITIONS: Record<CaseStatus, Partial<Record<CaseStatus, CaseActor[]>>> = {
  SUBMITTED: { ACCEPTED: ["RESPONDER"], CANCELLED: ["CUSTOMER", "OPERATOR"], CLOSED: ["OPERATOR"] },
  ACCEPTED: { EN_ROUTE: ["RESPONDER"], ARRIVED: ["RESPONDER"], CLOSED: ["RESPONDER", "OPERATOR"], CANCELLED: ["CUSTOMER", "OPERATOR"] },
  EN_ROUTE: { ARRIVED: ["RESPONDER"], CLOSED: ["RESPONDER", "OPERATOR"], CANCELLED: ["CUSTOMER", "OPERATOR"] },
  ARRIVED: { CLOSED: ["RESPONDER", "OPERATOR"] },
  CLOSED: {},
  CANCELLED: {},
};

export function canTransition(from: string, to: string, actor: CaseActor): boolean {
  const allowed = TRANSITIONS[from as CaseStatus]?.[to as CaseStatus];
  return Boolean(allowed?.includes(actor));
}

export function isOpen(status: string) {
  return status !== "CLOSED" && status !== "CANCELLED";
}

// ---- who may ask -------------------------------------------------------

export type Eligibility =
  | { ok: true }
  | { ok: false; reason: "switched_off" | "signed_out" | "not_verified" | "terms_not_accepted"; message: string };

/**
 * The directive's gate, on the server: signed in, identity checked by an
 * operator, and the service terms accepted. The phone number is part of the
 * account and is what the masked line calls.
 *
 * The message always carries the official numbers, because every refusal is a
 * moment when someone may be in danger and cannot use this.
 */
export function eligibility(input: {
  enabled: boolean;
  user: { idVerifiedAt: Date | null; safetyTermsAcceptedAt: Date | null } | null;
  termsEffectiveAt?: Date;
}): Eligibility {
  const termsEffectiveAt = input.termsEffectiveAt ?? CONTROL_ROOM_TERMS_EFFECTIVE_AT;
  const official = "If anyone is in danger right now, call 10111 (police) or 10177 (ambulance).";
  if (!input.enabled) {
    return { ok: false, reason: "switched_off", message: `Control Room is not available yet. ${official}` };
  }
  if (!input.user) {
    return { ok: false, reason: "signed_out", message: `Sign in to request Control Room help. ${official}` };
  }
  if (!input.user.idVerifiedAt) {
    return {
      ok: false, reason: "not_verified",
      message: `Control Room help needs your identity checked first. Upload your ID and a selfie, and an operator will confirm it. ${official}`,
    };
  }
  if (!input.user.safetyTermsAcceptedAt || input.user.safetyTermsAcceptedAt < termsEffectiveAt) {
    return { ok: false, reason: "terms_not_accepted", message: `Accept the Control Room terms to continue. ${official}` };
  }
  return { ok: true };
}

export function controlRoomEnabled() {
  return process.env.NOWWW_CONTROL_ROOM_ENABLED === "true";
}

/**
 * How long a case may wait for a responder before the customer is told that
 * nobody has accepted. Short on purpose: a person in trouble must not sit
 * watching a spinner.
 */
export function acknowledgementSeconds() {
  const value = Number(process.env.NOWWW_CONTROL_ROOM_ACK_SECONDS);
  return Number.isFinite(value) && value >= 30 && value <= 600 ? value : 90;
}

// ---- who is asked ------------------------------------------------------

export type ResponderCoverage = {
  id: string;
  name: string;
  services: string[];
  centreLat: number;
  centreLng: number;
  radiusKm: number;
  fees: unknown;
  approvalStatus: string;
};

/** The organisation's fee for a service in cents, or null when it has not set one. */
export function feeFor(org: Pick<ResponderCoverage, "fees">, service: ControlRoomService): number | null {
  const fees = org.fees as Record<string, unknown> | null;
  const value = fees && typeof fees === "object" ? fees[service] : undefined;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * The organisations that can be asked: approved, providing this service,
 * covering this point, and with a fee for it.
 *
 * A fee is required rather than assumed to be zero. An organisation that has
 * not said what it charges cannot be sent a customer who has agreed to a price.
 */
export function organisationsCovering<T extends ResponderCoverage>(
  orgs: T[],
  service: ControlRoomService,
  at: LatLng,
): T[] {
  return orgs.filter((org) =>
    org.approvalStatus === "APPROVED" &&
    org.services.includes(service) &&
    feeFor(org, service) !== null &&
    haversineKm(at, { lat: org.centreLat, lng: org.centreLng }) <= org.radiusKm,
  );
}

/**
 * What the customer agrees to before asking.
 *
 * The request goes to every covering organisation and the first to accept
 * takes it, so the price is not known until then. The customer is therefore
 * shown the most any of them charges, and is never charged more than that.
 */
export function quote(covering: ResponderCoverage[], service: ControlRoomService) {
  const fees = covering.map((org) => feeFor(org, service)).filter((f): f is number => f !== null);
  if (!fees.length) return null;
  const most = Math.max(...fees);
  const least = Math.min(...fees);
  return { maxFeeCents: most, minFeeCents: least, responders: covering.length };
}

// ---- telling the customer ----------------------------------------------

/** Short, unambiguous and readable over a phone: no 0/O, 1/I/L, 5/S, 2/Z. */
const REFERENCE_ALPHABET = "346789ABCDEFGHJKMNPQRTUVWXY";

/**
 * Web Crypto rather than node:crypto, so this module can also be imported by
 * the screens for its labels. Rejection sampling keeps every letter equally
 * likely: a plain modulo would favour the first few.
 */
export function newReference() {
  const n = REFERENCE_ALPHABET.length;
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buffer = new Uint32Array(1);
  let out = "";
  while (out.length < 6) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) out += REFERENCE_ALPHABET[buffer[0] % n];
  }
  return `CR-${out}`;
}

export type CaseForView = {
  status: string;
  submittedAt: Date;
  org?: { name: string } | null;
};

/**
 * One sentence for where a case stands, and whether the official numbers
 * should lead the screen.
 *
 * Every sentence is only as strong as what actually happened: nothing says
 * help is coming until a responder has accepted, and a case nobody has taken
 * in time says so, rather than waiting quietly.
 */
export function caseView(c: CaseForView, now = Date.now(), ackSeconds = acknowledgementSeconds()) {
  const waitedSeconds = Math.max(0, Math.floor((now - c.submittedAt.getTime()) / 1000));
  const who = c.org?.name ?? "The responder";
  switch (c.status) {
    case "SUBMITTED":
      return waitedSeconds >= ackSeconds
        ? { state: "UNANSWERED", line: "No responder has accepted yet. Call 10111 or 10177 now if anyone is in danger. We are still asking.", officialFirst: true }
        : { state: "SUBMITTED", line: "Sent to responders near you. Waiting for one to accept.", officialFirst: false };
    case "ACCEPTED":
      return { state: "ACCEPTED", line: `${who} has accepted and is getting ready.`, officialFirst: false };
    case "EN_ROUTE":
      return { state: "EN_ROUTE", line: `${who} is on the way.`, officialFirst: false };
    case "ARRIVED":
      return { state: "ARRIVED", line: `${who} says they have arrived.`, officialFirst: false };
    case "CLOSED":
      return { state: "CLOSED", line: "This case is closed.", officialFirst: false };
    case "CANCELLED":
      return { state: "CANCELLED", line: "This request was cancelled.", officialFirst: false };
    default:
      return { state: "UNKNOWN", line: "We could not read this case's status. Call 10111 or 10177 if anyone is in danger.", officialFirst: true };
  }
}

/**
 * What a responder may see of a case before their organisation has accepted
 * it: what, how urgent, roughly where. Never the pin, never the name in full,
 * never the number. The exact location is released only to the organisation
 * that accepts, which is also the only one that needs it.
 */
export function queueView(
  c: { id: string; reference: string; service: string; urgency: string; lat: number; lng: number; place: string | null; submittedAt: Date; safeToTalk: boolean; description: string | null },
  org: { centreLat: number; centreLng: number },
) {
  return {
    id: c.id,
    reference: c.reference,
    service: c.service,
    urgency: c.urgency,
    // Rounded: a queue needs "about 4 km", not a fix that can be walked to.
    distanceKm: Math.round(haversineKm({ lat: org.centreLat, lng: org.centreLng }, { lat: c.lat, lng: c.lng }) * 2) / 2,
    area: areaOnly(c.place),
    submittedAt: c.submittedAt,
    safeToTalk: c.safeToTalk,
    description: c.description,
  };
}

const STREET = /\b(road|rd|street|st|avenue|ave|drive|dr|lane|ln|crescent|cres|way|close|place|pl|boulevard|blvd|highway|hwy|terrace|circle|grove|walk)\b/i;
const TOO_BROAD = /^(south africa|eastern cape|free state|gauteng|kwazulu-natal|limpopo|mpumalanga|north west|northern cape|western cape)$/i;

/**
 * The suburb and town, and nothing that leads to a door.
 *
 * "12 Lighthouse Road, Umhlanga, Durban, KwaZulu-Natal, South Africa" becomes
 * "Umhlanga, Durban": a part with a number or a street word is dropped, and so
 * are the province and country, which tell a responder nothing.
 */
export function areaOnly(place: string | null): string | null {
  if (!place) return null;
  const parts = place.split(",").map((p) => p.trim()).filter(Boolean);
  const area = parts.filter((p) => !/\d/.test(p) && !STREET.test(p) && !TOO_BROAD.test(p));
  return area.slice(0, 2).join(", ") || null;
}
